'use strict';

const fs = require('node:fs');
const path = require('node:path');
const SafeClickML = require('../public/ml');

const projectDir = path.join(__dirname, '..');
const corpusPath = path.join(projectDir, 'data', 'uci', 'source', 'SMSSpamCollection');
const outputPath = path.join(projectDir, 'extension-model.json');

function loadCorpus() {
  const lines = fs.readFileSync(corpusPath, 'utf8').split(/\r?\n/);
  const examples = [];
  for (const line of lines) {
    const separator = line.indexOf('\t');
    if (separator < 0) continue;
    const label = line.slice(0, separator).trim();
    const text = line.slice(separator + 1).trim();
    if (text && (label === 'ham' || label === 'spam')) examples.push({ label, text });
  }
  return examples;
}

const examples = loadCorpus();
const baseline = SafeClickML.buildModel(examples);
baseline.validation = SafeClickML.evaluate(examples);
baseline.source = {
  name: 'UCI SMS Spam Collection',
  url: 'https://archive.ics.uci.edu/dataset/228/sms+spam+collection',
  doi: '10.24432/C5CC84',
  license: 'CC BY 4.0',
};
baseline.feedbackExamples = 0;
baseline.publicExamples = examples.length;
baseline.updatedAt = new Date().toISOString();
fs.writeFileSync(outputPath, `${JSON.stringify(baseline)}\n`, 'utf8');
console.log(`Built baseline model from ${examples.length} public SMS examples.`);
