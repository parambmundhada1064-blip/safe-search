'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const SafeClickML = require('./public/ml');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const CORPUS_FILE = path.join(DATA_DIR, 'uci', 'source', 'SMSSpamCollection');
const FEEDBACK_FILE = path.join(DATA_DIR, 'feedback.jsonl');
const MAX_BODY_BYTES = 36 * 1024;
const MAX_TEXT_CHARS = 8000;

const STATIC_FILES = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/ml.js', ['ml.js', 'text/javascript; charset=utf-8']],
  ['/reports', ['reports.html', 'text/html; charset=utf-8']],
  ['/reports.html', ['reports.html', 'text/html; charset=utf-8']],
  ['/reports.css', ['reports.css', 'text/css; charset=utf-8']],
  ['/reports.js', ['reports.js', 'text/javascript; charset=utf-8']],
  ['/favicon.svg', ['favicon.svg', 'image/svg+xml']],
]);

const SECURITY_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
};

function send(res, status, body, contentType = 'application/json; charset=utf-8') {
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': contentType,
    'Content-Length': payload.length,
  });
  res.end(payload);
}

function sendJson(res, status, value) {
  send(res, status, JSON.stringify(value));
}

function addSignal(signals, id, label, detail, evidence, points) {
  if (signals.some((signal) => signal.id === id)) return;
  signals.push({ id, label, detail, evidence, points });
}

function findEvidence(text, pattern) {
  const match = pattern.exec(text);
  return match ? match[0].trim().slice(0, 90) : '';
}

function readLabeledRows(filePath, delimiter = '\t') {
  if (!fs.existsSync(filePath)) return [];
  const rows = [];
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const separator = line.indexOf(delimiter);
    if (separator < 0) continue;
    const label = line.slice(0, separator).trim();
    const text = line.slice(separator + 1).trim();
    if (text && SafeClickML.labelName(label)) rows.push({ label, text });
  }
  return rows;
}

function readFeedbackExamples() {
  if (!fs.existsSync(FEEDBACK_FILE)) return [];
  const rows = [];
  for (const line of fs.readFileSync(FEEDBACK_FILE, 'utf8').split(/\r?\n/)) {
    try {
      const item = JSON.parse(line);
      if (typeof item.text === 'string' && SafeClickML.labelName(item.label)) rows.push({ label: item.label, text: item.text, createdAt: item.createdAt || null });
    } catch {
      // Skip incomplete lines left by an interrupted write.
    }
  }
  return rows;
}

const publicExamples = readLabeledRows(CORPUS_FILE);
let feedbackExamples = readFeedbackExamples();
const publicVocabulary = new Set(SafeClickML.buildModel(publicExamples).vocabulary);
const baselineValidation = SafeClickML.evaluate(publicExamples);
let model;

function retrainModel() {
  model = SafeClickML.buildModel([...publicExamples, ...feedbackExamples], publicVocabulary);
  model.validation = baselineValidation;
  model.feedbackExamples = feedbackExamples.length;
  model.source = {
    name: 'UCI SMS Spam Collection',
    url: 'https://archive.ics.uci.edu/dataset/228/sms+spam+collection',
    doi: '10.24432/C5CC84',
    license: 'CC BY 4.0',
  };
  model.updatedAt = new Date().toISOString();
}

function getModelSummary() {
  return {
    algorithm: model.algorithm,
    examples: model.examples,
    publicExamples: publicExamples.length,
    feedbackExamples: model.feedbackExamples,
    validation: model.validation,
    source: model.source,
    updatedAt: model.updatedAt,
  };
}

retrainModel();

function analyzeMessage(rawText) {
  const text = rawText.normalize('NFKC');
  const normalized = text.toLocaleLowerCase('en');
  const signals = [];

  const urgency = /\b(?:urgent(?:ly)?|immediately|right away|act now|today only|respond today|verify today|by today|within\s+\d+\s+(?:minutes?|hours?|days?)|expires?\s+(?:today|soon)|final\s+(?:warning|notice)|last chance|limited time)\b/i;
  const threat = /\b(?:account|card|access|service|wallet|profile|kyc)\b.{0,45}\b(?:blocked|suspended|locked|closed|terminated|disabled|frozen)\b|\b(?:blocked|suspended|locked|closed|terminated|disabled|frozen)\b.{0,45}\b(?:account|card|access|service|wallet|profile)\b/i;
  const sensitive = /\b(?:otp|one[- ]time (?:password|code)|password|passcode|pin|cvv|card details|bank details|kyc)\b/i;
  const request = /\b(?:share|send|provide|enter|confirm|submit|verify|update|click|tap)\b/i;
  const payment = /\b(?:pay|payment|fee|deposit|transfer|wire|gift card|processing charge|upfront|unlock fee)\b/i;
  const actionVerb = /\b(?:pay|send|transfer|claim|unlock|click|tap|act|verify|update|submit|provide)\b/i;
  const reward = /\b(?:you(?:'|’)ve won|winner|prize|reward|giveaway|job offer|high[- ]paying|guaranteed returns?|risk[- ]free profit|claim your)\b/i;
  const urlPattern = /\b(?:(?:https?:\/\/)?(?:www\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+(?:\/[^\s<>"']*)?)/gi;
  const urls = [...text.matchAll(urlPattern)].map((match) => match[0].replace(/[),.!?;:]+$/, ''));

  if (urgency.test(normalized)) {
    addSignal(signals, 'urgency', 'Time pressure', 'It uses urgent timing or asks for an immediate response.', findEvidence(text, urgency), 12);
  }
  if (threat.test(normalized)) {
    addSignal(signals, 'threat', 'Threat of account trouble', 'It warns that access, an account, or a service may be blocked or suspended.', findEvidence(text, threat), 18);
  }

  const sensitiveMatch = sensitive.exec(normalized);
  const requestMatch = request.exec(normalized);
  if (sensitiveMatch && requestMatch && Math.abs(sensitiveMatch.index - requestMatch.index) <= 120) {
    addSignal(signals, 'credentials', 'Verification or sensitive details', 'It mentions KYC, a login secret, or a one-time code alongside a request to act.', text.slice(Math.min(sensitiveMatch.index, requestMatch.index), Math.max(sensitiveMatch.index + sensitiveMatch[0].length, requestMatch.index + requestMatch[0].length)).trim().slice(0, 90), 26);
  }

  const paymentMatch = payment.exec(normalized);
  const actionMatch = actionVerb.exec(normalized);
  if (paymentMatch && actionMatch && Math.abs(paymentMatch.index - actionMatch.index) <= 120) {
    addSignal(signals, 'payment', 'Payment or fee language', 'It connects a payment, transfer, or fee with a requested action.', text.slice(Math.min(paymentMatch.index, actionMatch.index), Math.max(paymentMatch.index + paymentMatch[0].length, actionMatch.index + actionMatch[0].length)).trim().slice(0, 90), 24);
  }

  if (reward.test(normalized)) {
    addSignal(signals, 'offer', 'Prize, job, or high-return offer', 'Unexpected rewards and unusually attractive offers deserve a separate check.', findEvidence(text, reward), 18);
  }

  const suspiciousHosts = [];
  const shortenerHosts = new Set(['bit.ly', 'tinyurl.com', 't.co', 'is.gd', 'cutt.ly', 'rebrand.ly', 'shorturl.at', 'tiny.cc']);
  for (const value of urls) {
    try {
      const parsed = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
      const host = parsed.hostname.toLowerCase();
      if (shortenerHosts.has(host)) suspiciousHosts.push({ kind: 'shortener', host });
      else if (host.startsWith('xn--') || host.includes('.xn--')) suspiciousHosts.push({ kind: 'encoded', host });
      else if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) suspiciousHosts.push({ kind: 'ip', host });
      else if (parsed.username || parsed.password) suspiciousHosts.push({ kind: 'userinfo', host });
    } catch {
      // Ignore malformed URLs; they are not opened or fetched.
    }
  }

  if (suspiciousHosts.length) {
    const host = suspiciousHosts[0].host;
    const detailByKind = {
      shortener: 'A shortened address hides the final destination.',
      encoded: 'The address uses an encoded domain name that can be hard to inspect.',
      ip: 'The link points to a numeric network address instead of a familiar domain.',
      userinfo: 'The link includes extra sign-in information before its destination.',
    };
    addSignal(signals, 'link', 'Link destination needs checking', detailByKind[suspiciousHosts[0].kind], host, 26);
  } else if (urls.length) {
    addSignal(signals, 'link', 'Link destination not verified', 'This checker does not visit websites. Confirm the address through a separate, trusted route.', urls[0], 8);
  }

  const score = Math.min(100, signals.reduce((total, signal) => total + signal.points, 0));
  let level;
  let title;
  let summary;
  if (score >= 70) {
    level = 'high';
    title = 'Several warning signs';
    summary = 'This message combines multiple patterns commonly used to pressure or mislead people.';
  } else if (score >= 45) {
    level = 'elevated';
    title = 'Pause and verify';
    summary = 'This message has warning signs worth checking through a separate, trusted channel.';
  } else if (score >= 20) {
    level = 'guarded';
    title = 'Some warning signs';
    summary = 'A few details deserve a closer look before you respond or follow a link.';
  } else if (score > 0) {
    level = 'low';
    title = 'A small caution';
    summary = 'One common warning pattern appeared. Check the context before taking action.';
  } else {
    level = 'clear';
    title = 'No strong signals found';
    summary = 'This check did not find common warning patterns in the text you shared.';
  }

  const steps = [];
  if (signals.some((signal) => signal.id === 'credentials')) {
    steps.push('Never share an OTP, PIN, password, or full card details in response to a message.');
  }
  if (signals.some((signal) => signal.id === 'payment' || signal.id === 'offer')) {
    steps.push('Confirm fees and offers through a separate, official channel before paying or sharing details.');
  }
  if (signals.some((signal) => signal.id === 'threat')) {
    steps.push('Contact the bank or service using the number in its official app or on its known website.');
  }
  if (urls.length) {
    steps.push('Avoid the message link. Open the official app or type a known address yourself.');
  }
  if (steps.length === 0) {
    steps.push('If the message was unexpected, verify it through the service’s official app or a known contact.');
  }
  steps.push('A low score cannot confirm that a message is safe.');

  return { score, level, title, summary, signals, steps, analyzedLength: rawText.length };
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const error = new Error('Request is too large.');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const error = new Error('Please send valid JSON.');
    error.status = 400;
    throw error;
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (req.method === 'GET' && url.pathname === '/api/health') {
    return sendJson(res, 200, { status: 'ok', service: 'SafeClick' });
  }

  if (req.method === 'GET' && url.pathname === '/api/model') {
    return sendJson(res, 200, model);
  }

  if (req.method === 'GET' && url.pathname === '/api/reports') {
    const reports = feedbackExamples.map((item, index) => ({ id: index + 1, label: item.label, text: item.text, createdAt: item.createdAt }));
    return sendJson(res, 200, { reports, model: getModelSummary() });
  }

  if (req.method === 'POST' && url.pathname === '/api/analyze') {
    if (!req.headers['content-type']?.toLowerCase().includes('application/json')) {
      return sendJson(res, 415, { error: 'Please send the message as JSON.' });
    }
    try {
      const payload = await readJson(req);
      const text = typeof payload?.text === 'string' ? payload.text : '';
      if (!text.trim()) return sendJson(res, 400, { error: 'Paste a message or link to check.' });
      if (text.length > MAX_TEXT_CHARS) return sendJson(res, 413, { error: `Please keep the message under ${MAX_TEXT_CHARS.toLocaleString()} characters.` });
      const indicators = analyzeMessage(text);
      const machineLearning = SafeClickML.predict(model, text);
      return sendJson(res, 200, { ...indicators, machineLearning, model: getModelSummary() });
    } catch (error) {
      return sendJson(res, error.status || 400, { error: error.message || 'We could not read that message.' });
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/feedback') {
    if (!req.headers['content-type']?.toLowerCase().includes('application/json')) {
      return sendJson(res, 415, { error: 'Please send the example as JSON.' });
    }
    try {
      const payload = await readJson(req);
      const text = typeof payload?.text === 'string' ? payload.text.trim() : '';
      const label = SafeClickML.labelName(payload?.label);
      if (payload?.consent !== true) return sendJson(res, 400, { error: 'Please confirm that you want to share this labeled example.' });
      if (!text) return sendJson(res, 400, { error: 'The labeled example is empty.' });
      if (text.length > MAX_TEXT_CHARS) return sendJson(res, 413, { error: `Please keep the example under ${MAX_TEXT_CHARS.toLocaleString()} characters.` });
      if (!label) return sendJson(res, 400, { error: 'Choose either suspicious or legitimate.' });
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const createdAt = new Date().toISOString();
      fs.appendFileSync(FEEDBACK_FILE, `${JSON.stringify({ label, text, createdAt })}\n`, 'utf8');
      feedbackExamples.push({ label, text, createdAt });
      retrainModel();
      return sendJson(res, 201, { saved: true, feedbackExamples: feedbackExamples.length, model: getModelSummary() });
    } catch (error) {
      return sendJson(res, error.status || 400, { error: error.message || 'We could not save that example.' });
    }
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendJson(res, 405, { error: 'This action is not available.' });
  }

  const file = STATIC_FILES.get(url.pathname);
  if (!file) return sendJson(res, 404, { error: 'Page not found.' });
  const filePath = path.join(PUBLIC_DIR, file[0]);
  fs.readFile(filePath, (error, content) => {
    if (error) return sendJson(res, 500, { error: 'The page could not be loaded.' });
    if (req.method === 'HEAD') {
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'Content-Type': file[1],
        'Content-Length': content.length,
      });
      return res.end();
    }
    return send(res, 200, content, file[1]);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`SafeClick is ready at http://${HOST}:${PORT}`);
});
