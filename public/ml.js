(function attachSafeClickML(root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.SafeClickML = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createSafeClickML() {
  'use strict';

  const STOP_WORDS = new Set([
    'the', 'and', 'for', 'you', 'your', 'are', 'was', 'were', 'with', 'this', 'that', 'from', 'have', 'has', 'had',
    'but', 'not', 'all', 'can', 'will', 'just', 'our', 'out', 'get', 'got', 'its', 'they', 'them', 'then', 'than',
    'what', 'when', 'where', 'who', 'how', 'why', 'now', 'one', 'two', 'too', 'into', 'onto', 'over', 'under', 'about',
  ]);
  const INDEX_CACHE = new WeakMap();

  function vocabularyIndex(model) {
    if (!INDEX_CACHE.has(model)) INDEX_CACHE.set(model, new Map(model.vocabulary.map((token, index) => [token, index])));
    return INDEX_CACHE.get(model);
  }

  function tokenize(rawText) {
    const text = String(rawText || '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/\bhttps?:\/\/\S+/gi, ' ')
      .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, ' ')
      .replace(/\b\d{3,}\b/g, ' ');
    return (text.match(/[a-z]{2,}/g) || []).filter((token) => !STOP_WORDS.has(token)).slice(0, 400);
  }

  function labelName(label) {
    if (label === 'spam' || label === 'scam' || label === 'suspicious') return 'scam';
    if (label === 'ham' || label === 'legitimate' || label === 'benign') return 'legitimate';
    return null;
  }

  function buildModel(examples, allowedVocabulary = null) {
    const documents = { scam: 0, legitimate: 0 };
    const tokenTotals = { scam: 0, legitimate: 0 };
    const tokenCounts = { scam: new Map(), legitimate: new Map() };
    let usedExamples = 0;

    for (const example of examples) {
      const label = labelName(example.label);
      if (!label) continue;
      const tokens = tokenize(example.text).filter((token) => !allowedVocabulary || allowedVocabulary.has(token));
      if (tokens.length === 0) continue;
      documents[label] += 1;
      usedExamples += 1;
      for (const token of tokens) {
        tokenTotals[label] += 1;
        tokenCounts[label].set(token, (tokenCounts[label].get(token) || 0) + 1);
      }
    }

    const vocabulary = [...new Set([...tokenCounts.scam.keys(), ...tokenCounts.legitimate.keys()])].sort();
    const vocabularySize = Math.max(1, vocabulary.length);
    const totalDocuments = documents.scam + documents.legitimate;
    const logPriorScam = Math.log((documents.scam + 1) / (totalDocuments + 2));
    const logPriorLegitimate = Math.log((documents.legitimate + 1) / (totalDocuments + 2));
    const logScam = [];
    const logLegitimate = [];

    for (const token of vocabulary) {
      logScam.push(Math.log(((tokenCounts.scam.get(token) || 0) + 1) / (tokenTotals.scam + vocabularySize)));
      logLegitimate.push(Math.log(((tokenCounts.legitimate.get(token) || 0) + 1) / (tokenTotals.legitimate + vocabularySize)));
    }

    return {
      algorithm: 'multinomial-naive-bayes',
      version: 1,
      documents,
      vocabulary,
      logScam,
      logLegitimate,
      logPriorScam,
      logPriorLegitimate,
      examples: usedExamples,
    };
  }

  function predict(model, rawText) {
    const tokens = tokenize(rawText);
    const indexes = vocabularyIndex(model);
    const counts = new Map();
    for (const token of tokens) {
      if (indexes.has(token)) counts.set(token, Math.min(3, (counts.get(token) || 0) + 1));
    }

    if (counts.size < 2) return { score: 50, matchedTerms: counts.size, classified: false };

    let logScam = model.logPriorScam;
    let logLegitimate = model.logPriorLegitimate;
    for (const [token, count] of counts) {
      const index = indexes.get(token);
      logScam += model.logScam[index] * count;
      logLegitimate += model.logLegitimate[index] * count;
    }
    const difference = Math.max(-40, Math.min(40, logScam - logLegitimate));
    return {
      score: Math.round(100 / (1 + Math.exp(-difference))),
      matchedTerms: counts.size,
      classified: true,
    };
  }

  function evaluate(examples) {
    const train = [];
    const holdout = [];
    examples.forEach((example, index) => (index % 5 === 0 ? holdout : train).push(example));
    const model = buildModel(train);
    let truePositive = 0;
    let falsePositive = 0;
    let falseNegative = 0;
    let correct = 0;
    for (const example of holdout) {
      const label = labelName(example.label);
      if (!label) continue;
      const predictedScam = predict(model, example.text).score >= 50;
      const actualScam = label === 'scam';
      if (predictedScam === actualScam) correct += 1;
      if (predictedScam && actualScam) truePositive += 1;
      if (predictedScam && !actualScam) falsePositive += 1;
      if (!predictedScam && actualScam) falseNegative += 1;
    }
    const tested = holdout.length;
    const precision = truePositive / Math.max(1, truePositive + falsePositive);
    const recall = truePositive / Math.max(1, truePositive + falseNegative);
    const f1 = 2 * precision * recall / Math.max(1e-12, precision + recall);
    return {
      method: 'fixed 80/20 holdout; every fifth row held out',
      tested,
      accuracy: Math.round(100 * correct / Math.max(1, tested)),
      precision: Math.round(100 * precision),
      recall: Math.round(100 * recall),
      f1: Math.round(100 * f1),
    };
  }

  return { tokenize, buildModel, predict, evaluate, labelName };
});
