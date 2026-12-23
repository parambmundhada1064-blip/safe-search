(function startSafeClickPageMonitor() {
  'use strict';
  if (globalThis.__safeClickMonitorStarted) return;
  globalThis.__safeClickMonitorStarted = true;

  const MAX_PAGE_CHARS = 6000;
  const REMOVE_FROM_SCAN = 'script,style,noscript,iframe,svg,form,input,textarea,select,option,button,[contenteditable="true"],[aria-hidden="true"]';
  let enabled = false;
  let observer = null;
  let timer = null;
  let lastText = '';
  let pageTextForConsent = '';
  let model = null;

  function isSafeClickLocalSite() {
    return ['localhost', '127.0.0.1'].includes(location.hostname) && location.port === '3000';
  }

  if (isSafeClickLocalSite()) {
    chrome.runtime.sendMessage({
      type: 'SAFECLICK_SCAN_RESULT',
      result: { score: 0, level: 'clear', signals: [], mlScore: null, mlClassified: false, ignored: true },
    }).catch(() => {});
    return;
  }

  function extractPageText() {
    if (!document.body) return '';
    const visibleText = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    let length = 0;
    while ((node = walker.nextNode()) && length < MAX_PAGE_CHARS) {
      const parent = node.parentElement;
      if (!parent || parent.closest(REMOVE_FROM_SCAN) || parent.getClientRects().length === 0) continue;
      const style = getComputedStyle(parent);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const text = node.nodeValue.replace(/\s+/g, ' ').trim();
      if (!text) continue;
      visibleText.push(text);
      length += text.length;
    }
    const visibleLinks = [];
    for (const link of document.querySelectorAll('main a[href],article a[href],[role="main"] a[href]')) {
      if (link.closest('header,nav,footer,form') || link.getClientRects().length === 0) continue;
      try {
        const parsed = new URL(link.href);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') visibleLinks.push(`link destination ${parsed.protocol}//${parsed.hostname}`);
      } catch { /* Ignore malformed link targets. */ }
      if (visibleLinks.length >= 30) break;
    }
    return `${document.title || ''} ${visibleText.join(' ')} ${visibleLinks.join(' ')}`.slice(0, MAX_PAGE_CHARS);
  }

  function candidateBlocks(pageText) {
    const candidates = [];
    const seen = new Set();
    for (let offset = 0; offset < pageText.length && candidates.length < 12; offset += 500) {
      const text = pageText.slice(offset, offset + 650).trim();
      if (text.length >= 45) {
        candidates.push(text);
        seen.add(text);
      }
    }
    for (const element of document.querySelectorAll('h1,h2,h3,p,li,blockquote,article,[role="main"]')) {
      if (element.closest(REMOVE_FROM_SCAN) || element.getClientRects().length === 0) continue;
      const text = (element.innerText || '').replace(/\s+/g, ' ').trim();
      if (text.length < 35 || text.length > 700 || seen.has(text)) continue;
      seen.add(text);
      candidates.push(text);
      if (candidates.length >= 32) break;
    }
    if (!candidates.length && pageText) candidates.push(pageText.slice(0, 900));
    return candidates;
  }

  async function readModel() {
    const stored = await chrome.storage.local.get(['model', 'monitoring']);
    model = stored.model || null;
    enabled = Boolean(stored.monitoring);
    return enabled;
  }

  function scheduleScan() {
    if (!enabled || timer) return;
    timer = setTimeout(() => {
      timer = null;
      scanPage();
    }, 1200);
  }

  function disconnect() {
    if (observer) observer.disconnect();
    observer = null;
    clearTimeout(timer);
    timer = null;
  }

  async function scanPage() {
    if (!enabled || !document.body) return;
    const text = extractPageText();
    if (text.length < 45 || text === lastText) return;
    lastText = text;
    pageTextForConsent = text;

    const rules = globalThis.SafeClickPageRules.scan(text);
    let bestPrediction = null;
    if (model && globalThis.SafeClickML) {
      for (const candidate of candidateBlocks(text)) {
        const result = globalThis.SafeClickML.predict(model, candidate);
        if (!bestPrediction || result.score > bestPrediction.score) bestPrediction = result;
      }
    }

    chrome.runtime.sendMessage({
      type: 'SAFECLICK_SCAN_RESULT',
      result: {
        score: rules.score,
        level: rules.level,
        signals: rules.signals,
        mlScore: bestPrediction?.score ?? null,
        mlClassified: Boolean(bestPrediction?.classified && bestPrediction.matchedTerms >= 4),
      },
    }).catch(() => {});
  }

  function start() {
    if (!enabled || observer || !document.documentElement) return;
    observer = new MutationObserver(scheduleScan);
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    scanPage();
  }

  function stop() {
    enabled = false;
    lastText = '';
    pageTextForConsent = '';
    disconnect();
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'SAFECLICK_STOP') {
      stop();
      sendResponse({ ok: true });
      return false;
    }
    if (message?.type === 'SAFECLICK_GET_CONSENT_SAMPLE') {
      sendResponse({ text: pageTextForConsent });
      return false;
    }
    return false;
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    if (changes.model) {
      model = changes.model.newValue || null;
      scheduleScan();
    }
    if (changes.monitoring) {
      enabled = Boolean(changes.monitoring.newValue);
      if (enabled) start();
      else stop();
    }
  });

  readModel().then(() => { if (enabled) start(); }).catch(() => {});
})();
