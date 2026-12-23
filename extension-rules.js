(function attachSafeClickPageRules(root) {
  'use strict';

  const PATTERNS = [
    { id: 'urgency', label: 'Time pressure', points: 12, re: /\b(?:urgent(?:ly)?|immediately|right away|act now|today only|respond today|verify today|within\s+\d+\s+(?:minutes?|hours?|days?)|expires?\s+(?:today|soon)|final\s+(?:warning|notice)|last chance|limited time)\b/i },
    { id: 'threat', label: 'Threat of account trouble', points: 18, re: /\b(?:account|card|access|service|wallet|profile|kyc)\b.{0,45}\b(?:blocked|suspended|locked|closed|terminated|disabled|frozen)\b|\b(?:blocked|suspended|locked|closed|terminated|disabled|frozen)\b.{0,45}\b(?:account|card|access|service|wallet|profile)\b/i },
    { id: 'credential', label: 'Verification or sensitive details', points: 26, re: /\b(?:share|send|provide|enter|confirm|submit|verify|update)\b.{0,100}\b(?:otp|one[- ]time (?:password|code)|password|passcode|pin|cvv|card details|bank details|kyc)\b|\b(?:otp|one[- ]time (?:password|code)|password|passcode|pin|cvv|card details|bank details|kyc)\b.{0,100}\b(?:share|send|provide|enter|confirm|submit|verify|update)\b/i },
    { id: 'payment', label: 'Payment or fee language', points: 24, re: /\b(?:pay|payment|fee|deposit|transfer|wire|gift card|processing charge|upfront|unlock fee)\b.{0,100}\b(?:pay|send|transfer|claim|unlock|click|tap|act|verify|update|submit|provide)\b|\b(?:pay|send|transfer|claim|unlock|click|tap|act|verify|update|submit|provide)\b.{0,100}\b(?:pay|payment|fee|deposit|transfer|wire|gift card|processing charge|upfront|unlock fee)\b/i },
    { id: 'offer', label: 'Prize, job, or high-return offer', points: 18, re: /\b(?:you(?:'|’)ve won|winner|prize|reward|giveaway|job offer|high[- ]paying|guaranteed returns?|risk[- ]free profit|claim your)\b/i },
  ];

  function scan(text) {
    const matches = [];
    const normalized = String(text || '').normalize('NFKC');
    for (const pattern of PATTERNS) {
      const found = normalized.match(pattern.re);
      if (found) matches.push({ id: pattern.id, label: pattern.label, points: pattern.points, evidence: found[0].slice(0, 70) });
    }
    const urls = normalized.match(/\b(?:(?:https?:\/\/)?(?:www\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+(?:\/[^\s<>"']*)?)/gi) || [];
    const knownShortener = /\b(?:bit\.ly|tinyurl\.com|t\.co|is\.gd|cutt\.ly|rebrand\.ly|shorturl\.at|tiny\.cc)\b/i;
    if (urls.length && knownShortener.test(urls.join(' '))) {
      matches.push({ id: 'link', label: 'Shortened link', points: 26, evidence: urls[0].slice(0, 70) });
    } else if (urls.length) {
      matches.push({ id: 'link', label: 'Link destination not verified', points: 8, evidence: urls[0].slice(0, 70) });
    }
    const score = Math.min(100, matches.reduce((sum, item) => sum + item.points, 0));
    const level = score >= 70 ? 'high' : score >= 45 ? 'elevated' : score >= 20 ? 'guarded' : score > 0 ? 'low' : 'clear';
    return { score, level, signals: matches.map(({ id, label, evidence }) => ({ id, label, evidence })) };
  }

  root.SafeClickPageRules = { scan };
})(globalThis);
