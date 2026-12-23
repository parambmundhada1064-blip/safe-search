'use strict';

const ALL_SITES = { origins: ['<all_urls>'] };
const SCRIPT_ID = 'safeclick-page-monitor';
const MODEL_URLS = ['http://127.0.0.1:3000/api/model', 'http://localhost:3000/api/model'];

async function getModelFromBundle() {
  const response = await fetch(chrome.runtime.getURL('extension-model.json'));
  if (!response.ok) throw new Error('Bundled model unavailable');
  return response.json();
}

async function refreshModel() {
  for (const url of MODEL_URLS) {
    try {
      const response = await fetch(url, { cache: 'no-store' });
      if (!response.ok) continue;
      const model = await response.json();
      await chrome.storage.local.set({ model });
      return model;
    } catch {
      // Keep the bundled or last-synced model when the local server is stopped.
    }
  }
  return null;
}

async function registerMonitor() {
  const registered = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] });
  if (registered.length) return;
  await chrome.scripting.registerContentScripts([{
    id: SCRIPT_ID,
    matches: ['<all_urls>'],
    js: ['extension-rules.js', 'public/ml.js', 'extension-content.js'],
    runAt: 'document_idle',
    world: 'ISOLATED',
    persistAcrossSessions: true,
  }]);
}

async function injectOpenTabs() {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!Number.isInteger(tab.id)) continue;
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['extension-rules.js', 'public/ml.js', 'extension-content.js'],
      });
    } catch {
      // Chrome-owned pages and the web store do not allow content scripts.
    }
  }
}

async function enableMonitor() {
  const permission = await chrome.permissions.contains(ALL_SITES);
  if (!permission) return { ok: false, error: 'Allow SafeClick to read websites before turning on monitoring.' };
  await chrome.storage.local.set({ monitoring: true });
  await registerMonitor();
  await refreshModel();
  await injectOpenTabs();
  return { ok: true };
}

async function disableMonitor() {
  await chrome.storage.local.set({ monitoring: false });
  const registered = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] });
  if (registered.length) await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!Number.isInteger(tab.id)) continue;
    try { await chrome.tabs.sendMessage(tab.id, { type: 'SAFECLICK_STOP' }); } catch { /* No active SafeClick script in this tab. */ }
    await chrome.action.setBadgeText({ tabId: tab.id, text: '' });
  }
  await chrome.storage.session.clear();
  return { ok: true };
}

async function getPopupState(tabId) {
  const [settings, model] = await Promise.all([
    chrome.storage.local.get(['monitoring', 'model']),
    refreshModel(),
  ]);
  const currentModel = model || settings.model || await getModelFromBundle();
  if (!settings.model) await chrome.storage.local.set({ model: currentModel });
  const saved = Number.isInteger(tabId) ? await chrome.storage.session.get(`scan-${tabId}`) : {};
  const result = Number.isInteger(tabId) ? saved[`scan-${tabId}`] || null : null;
  return {
    monitoring: Boolean(settings.monitoring),
    result,
    model: {
      algorithm: currentModel.algorithm,
      examples: currentModel.examples,
      publicExamples: currentModel.publicExamples || currentModel.examples,
      feedbackExamples: currentModel.feedbackExamples || 0,
      validation: currentModel.validation,
      source: currentModel.source,
    },
  };
}

chrome.runtime.onInstalled.addListener(async () => {
  try {
    const { model } = await chrome.storage.local.get('model');
    if (!model) await chrome.storage.local.set({ model: await getModelFromBundle() });
  } catch { /* The bundled rules still work if model setup fails. */ }
});

chrome.runtime.onStartup.addListener(async () => {
  const { monitoring } = await chrome.storage.local.get('monitoring');
  if (monitoring && await chrome.permissions.contains(ALL_SITES)) {
    try {
      await registerMonitor();
      await refreshModel();
      await injectOpenTabs();
    } catch { /* The popup will explain if the permission was revoked. */ }
  }
});

chrome.permissions.onRemoved.addListener(async () => {
  if (!await chrome.permissions.contains(ALL_SITES)) await disableMonitor();
});

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove(`scan-${tabId}`);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'SAFECLICK_SCAN_RESULT' && Number.isInteger(sender.tab?.id)) {
    const result = {
      score: Number(message.result?.score) || 0,
      level: message.result?.level || 'clear',
      signals: Array.isArray(message.result?.signals) ? message.result.signals.slice(0, 5).map(({ id, label }) => ({ id, label })) : [],
      mlScore: Number.isFinite(message.result?.mlScore) ? message.result.mlScore : null,
      mlClassified: Boolean(message.result?.mlClassified),
      ignored: Boolean(message.result?.ignored),
      scannedAt: Date.now(),
    };
    const tabId = sender.tab.id;
    chrome.storage.session.set({ [`scan-${tabId}`]: result });
    const flagged = result.score >= 45 || (result.mlClassified && result.mlScore >= 92);
    chrome.action.setBadgeBackgroundColor({ tabId, color: flagged ? '#c94e45' : '#17876e' });
    chrome.action.setBadgeText({ tabId, text: flagged ? '!' : '' });
    sendResponse({ ok: true });
    return false;
  }

  if (message?.type === 'SAFECLICK_ENABLE') {
    enableMonitor().then(sendResponse).catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if (message?.type === 'SAFECLICK_DISABLE') {
    disableMonitor().then(sendResponse).catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if (message?.type === 'SAFECLICK_STATE') {
    getPopupState(message.tabId).then(sendResponse).catch((error) => sendResponse({ error: error.message }));
    return true;
  }
  if (message?.type === 'SAFECLICK_REFRESH_MODEL') {
    refreshModel().then(sendResponse).catch(() => sendResponse(null));
    return true;
  }
  return false;
});
