'use strict';

const reportList = document.querySelector('#report-list');
const listCount = document.querySelector('#list-count');
const labelFilter = document.querySelector('#label-filter');
const searchInput = document.querySelector('#search-input');
const errorMessage = document.querySelector('#error-message');
let allReports = [];

function renderReports() {
  const label = labelFilter.value;
  const query = searchInput.value.trim().toLocaleLowerCase();
  const visible = allReports.filter((report) => {
    const matchesLabel = label === 'all' || report.label === label;
    const matchesText = !query || report.text.toLocaleLowerCase().includes(query);
    return matchesLabel && matchesText;
  });
  reportList.replaceChildren();
  listCount.textContent = `${visible.length} shown · ${allReports.length} total`;
  if (!visible.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = allReports.length ? 'No reports match those filters.' : 'No one has shared a labeled example yet.';
    reportList.append(empty);
    return;
  }

  for (const report of visible) {
    const card = document.createElement('article');
    card.className = 'report-card';
    const head = document.createElement('div');
    head.className = 'report-card-head';
    const badge = document.createElement('span');
    badge.className = 'label-badge';
    badge.dataset.label = report.label;
    badge.textContent = report.label === 'scam' ? 'LIKELY SCAM' : 'LEGITIMATE';
    const timestamp = document.createElement('time');
    timestamp.className = 'timestamp';
    if (report.createdAt) {
      timestamp.dateTime = report.createdAt;
      timestamp.textContent = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(report.createdAt));
    } else {
      timestamp.textContent = 'Date unavailable';
    }
    head.append(badge, timestamp);
    const text = document.createElement('pre');
    text.className = 'report-text';
    text.textContent = report.text;
    card.append(head, text);
    reportList.append(card);
  }
}

async function loadReports() {
  const refresh = document.querySelector('#refresh-button');
  refresh.disabled = true;
  errorMessage.hidden = true;
  listCount.textContent = 'Loading reports…';
  try {
    const response = await fetch('/api/reports', { cache: 'no-store' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not load reports.');
    allReports = Array.isArray(data.reports) ? data.reports.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)) : [];
    document.querySelector('#total-count').textContent = String(allReports.length);
    document.querySelector('#scam-count').textContent = String(allReports.filter((item) => item.label === 'scam').length);
    document.querySelector('#legitimate-count').textContent = String(allReports.filter((item) => item.label === 'legitimate').length);
    document.querySelector('#training-count').textContent = String(data.model?.feedbackExamples || 0);
    renderReports();
  } catch (error) {
    errorMessage.textContent = error.message || 'Could not load reports. Check that the SafeClick server is running.';
    errorMessage.hidden = false;
    listCount.textContent = 'Unable to load reports';
  } finally {
    refresh.disabled = false;
  }
}

document.querySelector('#refresh-button').addEventListener('click', loadReports);
labelFilter.addEventListener('change', renderReports);
searchInput.addEventListener('input', renderReports);
loadReports();
