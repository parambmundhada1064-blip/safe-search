'use strict';

const monitorToggle = document.querySelector('#monitor-toggle');
const monitorState = document.querySelector('#monitor-state');
const serverStatus = document.querySelector('#server-status');
const noResult = document.querySelector('#no-result');
const scanResult = document.querySelector('#scan-result');
const ruleScore = document.querySelector('#rule-score');
const mlScore = document.querySelector('#ml-score');
const scanSummary = document.querySelector('#scan-summary');
const signalList = document.querySelector('#signal-list');
const clearNote = document.querySelector('#clear-note');
const scanTime = document.querySelector('#scan-time');
const modelCount = document.querySelector('#model-count');
const modelMetrics = document.querySelector('#model-metrics');
const contributionStatus = document.querySelector('#contribution-status');
const consentDialog = document.querySelector('#consent-dialog');
const consentCheckbox = document.querySelector('#consent-checkbox');
const confirmShare = document.querySelector('#confirm-share');
const dialogError = document.querySelector('#dialog-error');
const preview = document.querySelector('#sample-preview');

let activeTabId = null;
let pendingSample = null;
let pendingLabel = null;
let isMonitoring = false;
monitorToggle.disabled = true;

function sendMessage(message) {
  return chrome.runtime.sendMessage(message);
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tabs[0] || null;
}

function renderModel(model) {
  if (!model) return;
  const feedbackCount = Number(model.feedbackExamples) || 0;
  const publicCount = Number(model.publicExamples ?? model.examples) || 0;
  modelCount.textContent = `${publicCount.toLocaleString()} public examples · ${feedbackCount.toLocaleString()} opted-in labels`;
  const metrics = model.validation;
  if (metrics) modelMetrics.textContent = `Public holdout: accuracy ${metrics.accuracy}%, precision ${metrics.precision}%, recall ${metrics.recall}%, F1 ${metrics.f1}%. This is not an estimate for websites.`;
}

function renderResult(result) {
  if (!result) {
    noResult.hidden = false;
    noResult.textContent = 'Open a web page with monitoring on. SafeClick checks its text for common warning patterns.';
    scanResult.hidden = true;
    scanTime.textContent = 'Waiting for a scan';
    document.querySelectorAll('.label-button').forEach((button) => { button.disabled = false; });
    return;
  }
  if (result.ignored) {
    noResult.hidden = false;
    noResult.textContent = 'SafeClick skips its own local website and does not offer it as a training sample.';
    scanResult.hidden = true;
    scanTime.textContent = 'Skipped';
    document.querySelectorAll('.label-button').forEach((button) => { button.disabled = true; });
    return;
  }
  document.querySelectorAll('.label-button').forEach((button) => { button.disabled = false; });
  noResult.hidden = true;
  scanResult.hidden = false;
  ruleScore.textContent = String(result.score);
  mlScore.textContent = result.mlClassified ? `${result.mlScore}%` : 'Not enough text';
  scanSummary.textContent = result.score >= 45 || (result.mlClassified && result.mlScore >= 92)
    ? 'Some warning patterns appeared. Verify through a separate, trusted source.'
    : 'No strong signals found. A low score cannot confirm a page is safe.';
  signalList.replaceChildren();
  for (const signal of result.signals || []) {
    const item = document.createElement('li');
    item.textContent = signal.label;
    signalList.append(item);
  }
  clearNote.hidden = result.signals?.length > 0 || (result.mlClassified && result.mlScore >= 92);
  const elapsed = Math.max(0, Math.round((Date.now() - result.scannedAt) / 1000));
  scanTime.textContent = elapsed < 8 ? 'Just scanned' : `Scanned ${elapsed}s ago`;
}

function renderState(state) {
  const enabled = Boolean(state?.monitoring);
  isMonitoring = enabled;
  monitorState.textContent = enabled ? 'ON' : 'OFF';
  monitorState.dataset.active = String(enabled);
  monitorToggle.textContent = enabled ? 'Turn off monitoring' : 'Turn on monitoring';
  monitorToggle.dataset.active = String(enabled);
  renderResult(state?.result);
  renderModel(state?.model);
}

async function loadState() {
  try {
    const tab = await getActiveTab();
    activeTabId = Number.isInteger(tab?.id) ? tab.id : null;
    const state = await sendMessage({ type: 'SAFECLICK_STATE', tabId: activeTabId });
    renderState(state);
    const response = await fetch('http://127.0.0.1:3000/api/health', { cache: 'no-store' });
    serverStatus.textContent = response.ok ? 'Server connected' : 'Server unavailable';
    serverStatus.dataset.state = response.ok ? 'online' : 'offline';
    if (response.ok) {
      const updatedState = await sendMessage({ type: 'SAFECLICK_STATE', tabId: activeTabId });
      renderState(updatedState);
    }
  } catch {
    serverStatus.textContent = 'Server offline · bundled model';
    serverStatus.dataset.state = 'offline';
  } finally {
    monitorToggle.disabled = false;
  }
}

monitorToggle.addEventListener('click', async () => {
  monitorToggle.disabled = true;
  try {
    if (isMonitoring) {
      await sendMessage({ type: 'SAFECLICK_DISABLE' });
    } else {
      const granted = await chrome.permissions.request({ origins: ['<all_urls>'] });
      if (!granted) {
        serverStatus.textContent = 'Website permission was not granted';
        serverStatus.dataset.state = 'offline';
        return;
      }
      const result = await sendMessage({ type: 'SAFECLICK_ENABLE' });
      if (!result?.ok) throw new Error(result?.error || 'Could not start monitoring.');
    }
    await loadState();
  } catch (error) {
    serverStatus.textContent = error.message || 'Could not change monitoring';
    serverStatus.dataset.state = 'offline';
  } finally {
    monitorToggle.disabled = false;
  }
});

for (const button of document.querySelectorAll('.label-button')) {
  button.addEventListener('click', async () => {
    contributionStatus.textContent = '';
    if (!Number.isInteger(activeTabId)) {
      contributionStatus.textContent = 'This tab cannot be shared.';
      return;
    }
    try {
      const response = await chrome.tabs.sendMessage(activeTabId, { type: 'SAFECLICK_GET_CONSENT_SAMPLE' });
      if (!response?.text || response.text.length < 45) {
        contributionStatus.textContent = 'Turn on monitoring and wait for a page scan first.';
        return;
      }
      pendingSample = response.text;
      pendingLabel = button.dataset.label;
      document.querySelector('#consent-heading').textContent = pendingLabel === 'scam' ? 'Share as likely scam?' : 'Share as legitimate?';
      document.querySelector('#consent-copy').textContent = 'This sends the visible text from this tab to your SafeClick server. The server stores the text and your label to train the model. Review the text below and do not share private content.';
      preview.textContent = pendingSample;
      consentCheckbox.checked = false;
      confirmShare.disabled = true;
      dialogError.hidden = true;
      consentDialog.showModal();
    } catch {
      contributionStatus.textContent = 'The page text is not available. Try reloading the tab with monitoring on.';
    }
  });
}

consentCheckbox.addEventListener('change', () => {
  confirmShare.disabled = !consentCheckbox.checked;
});
document.querySelector('#cancel-share').addEventListener('click', () => consentDialog.close());
confirmShare.addEventListener('click', async () => {
  if (!pendingSample || !pendingLabel || !consentCheckbox.checked) return;
  confirmShare.disabled = true;
  dialogError.hidden = true;
  try {
    let response;
    for (const base of ['http://127.0.0.1:3000', 'http://localhost:3000']) {
      try {
        response = await fetch(`${base}/api/feedback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: pendingSample, label: pendingLabel, consent: true }),
        });
        break;
      } catch { /* Try the IPv4 loopback alias. */ }
    }
    if (!response) throw new Error('Start the SafeClick server, then try again.');
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'The example could not be shared.');
    contributionStatus.textContent = 'Thanks. Your labeled example was added to the training data.';
    consentDialog.close();
    pendingSample = null;
    pendingLabel = null;
    await sendMessage({ type: 'SAFECLICK_REFRESH_MODEL' });
    await loadState();
  } catch (error) {
    dialogError.textContent = error.message || 'Could not share the example.';
    dialogError.hidden = false;
    confirmShare.disabled = !consentCheckbox.checked;
  }
});

loadState();
