'use strict';

const form = document.querySelector('#checker-form');
const input = document.querySelector('#message-input');
const sampleButton = document.querySelector('#sample-button');
const clearButton = document.querySelector('#clear-button');
const checkButton = document.querySelector('#check-button');
const charCount = document.querySelector('#char-count');
const errorMessage = document.querySelector('#form-error');
const resultCard = document.querySelector('#result-card');
const resultStateText = document.querySelector('#result-state-text');
const emptyState = document.querySelector('#empty-state');
const analysisState = document.querySelector('#analysis-state');
const scoreRing = document.querySelector('#score-ring');
const ringValue = document.querySelector('#ring-value');
const scoreValue = document.querySelector('#score-value');
const riskPill = document.querySelector('#risk-pill');
const resultTitle = document.querySelector('#result-title');
const resultSummary = document.querySelector('#result-summary');
const signalCount = document.querySelector('#signal-count');
const signalList = document.querySelector('#signal-list');
const stepsList = document.querySelector('#steps-list');
const mlScore = document.querySelector('#ml-score');
const mlProgress = document.querySelector('#ml-progress');
const mlExplanation = document.querySelector('#ml-explanation');
const mlValidation = document.querySelector('#ml-validation');
const feedbackStatus = document.querySelector('#feedback-status');
const feedbackDialog = document.querySelector('#feedback-dialog');
const feedbackConsent = document.querySelector('#feedback-consent');
const feedbackPreview = document.querySelector('#feedback-preview');
const confirmFeedback = document.querySelector('#confirm-feedback');
const feedbackError = document.querySelector('#feedback-error');

let pendingFeedbackLabel = null;

const SAMPLE = 'Bank notice: Your KYC expires today. Verify now or your account may be blocked. https://bit.ly/check-account';

function updateCount() {
  charCount.textContent = `${input.value.length.toLocaleString()} / 8,000`;
}

function showError(message) {
  errorMessage.textContent = message;
  errorMessage.hidden = false;
}

function clearError() {
  errorMessage.textContent = '';
  errorMessage.hidden = true;
}

function addTextElement(parent, tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text;
  parent.append(element);
  return element;
}

function renderResult(result) {
  emptyState.hidden = true;
  analysisState.hidden = false;
  scoreRing.dataset.level = result.level;
  riskPill.dataset.level = result.level;
  scoreRing.setAttribute('aria-valuenow', String(result.score));
  scoreValue.textContent = String(result.score);
  ringValue.setAttribute('stroke-dasharray', `${(result.score / 100) * 214} 214`);
  riskPill.textContent = result.level === 'clear' ? 'No strong signals' : result.title;
  resultTitle.textContent = result.title;
  resultSummary.textContent = result.summary;
  const learned = result.machineLearning;
  mlScore.textContent = learned?.classified ? `${learned.score}%` : '—';
  mlProgress.value = learned?.classified ? learned.score : 50;
  mlExplanation.textContent = !learned?.classified
    ? 'There were not enough matching terms for the model to compare this text.'
    : learned.score >= 80
      ? 'The model found patterns more like its suspicious-message examples.'
      : learned.score <= 20
        ? 'The model found patterns more like its legitimate-message examples.'
        : 'The model found a mixed pattern. Review the message and the rule signals.';
  if (result.model?.validation) {
    const metric = result.model.validation;
    mlValidation.textContent = `Historical SMS holdout: accuracy ${metric.accuracy}%, precision ${metric.precision}%, recall ${metric.recall}%, F1 ${metric.f1}%. Not an estimate for websites.`;
  }
  feedbackStatus.textContent = '';
  signalCount.textContent = `${result.signals.length} ${result.signals.length === 1 ? 'pattern' : 'patterns'}`;
  signalList.replaceChildren();
  stepsList.replaceChildren();

  if (result.signals.length === 0) {
    addTextElement(signalList, 'li', 'no-signals', 'No common warning patterns matched this time. A message can still be unsafe even when no signals are found.');
  } else {
    for (const signal of result.signals) {
      const item = document.createElement('li');
      item.className = 'signal-item';
      addTextElement(item, 'span', 'signal-mark', '!');
      const copy = document.createElement('div');
      addTextElement(copy, 'strong', '', signal.label);
      addTextElement(copy, 'p', '', signal.detail);
      if (signal.evidence) {
        const evidence = document.createElement('p');
        evidence.className = 'signal-evidence';
        evidence.textContent = `Matched: “${signal.evidence}”`;
        copy.append(evidence);
      }
      item.append(copy);
      signalList.append(item);
    }
  }

  for (const step of result.steps) addTextElement(stepsList, 'li', '', step);
  resultCard.dataset.state = 'done';
  resultStateText.textContent = 'Check complete';
}

async function checkMessage() {
  if (checkButton.disabled) return;
  clearError();
  const text = input.value.trim();
  if (!text) {
    showError('Paste a message or link first.');
    input.focus();
    return;
  }

  checkButton.disabled = true;
  sampleButton.disabled = true;
  clearButton.disabled = true;
  form.setAttribute('aria-busy', 'true');
  resultCard.setAttribute('aria-busy', 'true');
  resultCard.dataset.state = 'loading';
  resultStateText.textContent = 'Checking patterns…';
  checkButton.querySelector('.button-label').textContent = 'Checking…';

  try {
    const response = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'We could not check that message. Please try again.');
    renderResult(data);
  } catch (error) {
    resultCard.dataset.state = 'ready';
    resultStateText.textContent = 'Ready when you are';
    showError(error.message || 'The checker could not connect. Please try again.');
  } finally {
    checkButton.disabled = false;
    sampleButton.disabled = false;
    clearButton.disabled = false;
    form.removeAttribute('aria-busy');
    resultCard.setAttribute('aria-busy', 'false');
    checkButton.querySelector('.button-label').textContent = 'Check this message';
  }
}

input.addEventListener('input', () => {
  updateCount();
  if (!analysisState.hidden) {
    emptyState.hidden = false;
    analysisState.hidden = true;
    resultCard.dataset.state = 'ready';
    resultStateText.textContent = 'Message changed — check again';
  }
});
form.addEventListener('submit', (event) => {
  event.preventDefault();
  checkMessage();
});
sampleButton.addEventListener('click', () => {
  input.value = SAMPLE;
  updateCount();
  clearError();
  checkMessage();
});
clearButton.addEventListener('click', () => {
  input.value = '';
  updateCount();
  clearError();
  emptyState.hidden = false;
  analysisState.hidden = true;
  resultCard.dataset.state = 'ready';
  resultStateText.textContent = 'Ready when you are';
  input.focus();
});

for (const button of document.querySelectorAll('[data-feedback-label]')) {
  button.addEventListener('click', () => {
    pendingFeedbackLabel = button.dataset.feedbackLabel;
    document.querySelector('#feedback-dialog-title').textContent = pendingFeedbackLabel === 'scam' ? 'Share as likely scam?' : 'Share as legitimate?';
    feedbackPreview.textContent = input.value.trim();
    feedbackConsent.checked = false;
    confirmFeedback.disabled = true;
    feedbackError.hidden = true;
    feedbackDialog.showModal();
  });
}

feedbackConsent.addEventListener('change', () => {
  confirmFeedback.disabled = !feedbackConsent.checked;
});
document.querySelector('#cancel-feedback').addEventListener('click', () => feedbackDialog.close());
confirmFeedback.addEventListener('click', async () => {
  const text = input.value.trim();
  if (!pendingFeedbackLabel || !text || !feedbackConsent.checked) return;
  confirmFeedback.disabled = true;
  feedbackError.hidden = true;
  try {
    const response = await fetch('/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, label: pendingFeedbackLabel, consent: true }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'The example could not be shared.');
    feedbackStatus.textContent = `Shared with your label. The model now includes ${data.model.feedbackExamples} opted-in examples.`;
    feedbackDialog.close();
    pendingFeedbackLabel = null;
  } catch (error) {
    feedbackError.textContent = error.message || 'Could not share the example.';
    feedbackError.hidden = false;
    confirmFeedback.disabled = !feedbackConsent.checked;
  }
});

updateCount();
