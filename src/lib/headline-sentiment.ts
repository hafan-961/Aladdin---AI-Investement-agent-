// ============================================
// Alladin – Headline Sentiment
// ============================================
// Scores news headlines by the finance words they contain. Pure functions:
// the same headlines always give the same score.
// ============================================

import type { NewsItem } from './agents/state';
import { normalizeName } from './fuzzy';

/** Phrases whose meaning differs from their single words. Checked first. */
const PHRASES: [RegExp, number][] = [
  [/\b(?:rally|rallies|rallying|rebounds?|recovers?|bounces?) (?:off|from) (?:a |its )?(?:\S+ )?lows?\b/g, 1],
  [/\b(?:loss|losses|deficit) (?:narrows?|narrowed|shrinks?|shrank)\b/g, 1],
  [/\b(?:profit|profits|revenue|sales|earnings|margins?) (?:warning|miss|misses)\b/g, -1],
  [/\b(?:record|all[- ]time|52[- ]week|multi[- ]year|\w+[- ]month) highs?\b/g, 1],
  [/\b(?:record|all[- ]time|52[- ]week|multi[- ]year|\w+[- ]month) lows?\b/g, -1],
  [/\b(?:rate|tax|price) cuts?\b/g, 0],
  [/\bcuts? (?:costs?|debt|losses)\b/g, 1],
  [/\b(?:golden|bullish) cross\b/g, 1],
  [/\bdeath cross\b/g, -1],
  [/\b(?:lay|lays|laying|laid) off\b/g, -1],
  [/\bin the red\b/g, -1],
  [/\bdown (?:about |nearly |over |more than )?\d[\d.]*(?:%| percent)/g, -1],
  [/\bup (?:about |nearly |over |more than )?\d[\d.]*(?:%| percent)/g, 1],
  [/\bshort[- ]sellers?\b/g, -1],
  [/\b(?:stock|share) gains?\b/g, 1],
];

const POSITIVE = new Set(
  `beat beats beating surge surges surged surging soar soars soared soaring jump jumps jumped rally rallies rallied
  gain gains gained rise rises rose rising climb climbs climbed upgrade upgrades upgraded outperform outperforms
  outperformed record strong stronger strongest growth grows grew boost boosts boosted win wins won winning
  profitable bullish upside rebound rebounds rebounded recover recovers recovered recovery expand expands expanded expansion
  breakthrough milestone approval approved success successful optimistic optimism outpaces outpaced tops topped
  higher rallying climbing advances advanced gainers award awarded buyback overtakes accelerates accelerated doubles doubled triples tripled`.split(/\s+/)
);

const NEGATIVE = new Set(
  `miss misses missed fall falls fell falling drop drops dropped dropping plunge plunges plunged plunging slump slumps
  slumped tumble tumbles tumbled slide slides slid sliding sink sinks sank crash crashes crashed decline declines declined
  declining lose loses losing loss losses lost downgrade downgrades downgraded underperform underperforms underperformed
  weak weaker weakest cut cuts slashed slashes layoff layoffs fraud scam probe probes investigation investigated lawsuit
  lawsuits sued sues fine fined penalty penalties recall recalls recalling recalled bankruptcy bankrupt insolvency default
  defaults warning warns warned bearish downside concern concerns worry worries fear fears risk risks panic crisis breach
  breached hack hacked glitch outage halt halts halted delay delays delayed ban banned bans scandal resign resigns resigned
  exit exits dispute disputes lower worst selloff sell-off trouble struggles struggling struggle shutdown pressure
  widens widened overvalued slip slips slipped setback setbacks problem problems killed shuttered decliners laggard laggards disappointing disappoints disappointed shortfall`.split(/\s+/)
);

const NEGATIONS = new Set(['not', 'no', 'never', 'without', "won't", "doesn't", "isn't", "didn't", 'avoids', 'avoid', 'denies', 'despite']);

/** –1 (all bad news) to +1 (all good news). 0 when nothing in it is good or bad. */
export function scoreHeadline(headline: string): number {
  let text = headline.toLowerCase().replace(/[’‘]/g, "'");
  let positive = 0;
  let negative = 0;

  for (const [phrase, value] of PHRASES) {
    text = text.replace(phrase, () => {
      if (value > 0) positive++;
      if (value < 0) negative++;
      return ' ';
    });
  }

  const words = text.match(/[a-z][a-z'-]*/g) ?? [];
  words.forEach((word, i) => {
    const value = POSITIVE.has(word) ? 1 : NEGATIVE.has(word) ? -1 : 0;
    if (value === 0) return;
    const isNegated = NEGATIONS.has(words[i - 1]) || NEGATIONS.has(words[i - 2]);
    if (value > 0 !== isNegated) positive++;
    else negative++;
  });

  return positive + negative === 0 ? 0 : (positive - negative) / (positive + negative);
}

export interface HeadlineSummary {
  score: number; // 0 – 100, 50 = balanced or no news
  positive: number;
  negative: number;
  neutral: number;
}

/** Overall mood of a set of headlines. A few headlines alone cannot reach an extreme. */
export function summarizeHeadlines(items: NewsItem[]): HeadlineSummary {
  const positive = items.filter((n) => n.sentiment > 0).length;
  const negative = items.filter((n) => n.sentiment < 0).length;
  const total = items.reduce((sum, n) => sum + n.sentiment, 0);
  return {
    score: Math.round(50 + (50 * total) / (items.length + 2)),
    positive,
    negative,
    neutral: items.length - positive - negative,
  };
}

/** True when the text names the company (whole words, "Haldiram's" counts for "Haldiram"). */
export function mentionsCompany(text: string, names: string[]): boolean {
  const haystack = ` ${normalizeName(text)} `;
  return names.some((name) => {
    const needle = normalizeName(name);
    return needle !== '' && (haystack.includes(` ${needle} `) || haystack.includes(` ${needle}s `));
  });
}
