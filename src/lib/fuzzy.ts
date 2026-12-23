// ============================================
// Alladin – Fuzzy Company-Name Matching
// ============================================
// Pure string helpers (no network, no LLM) that score how closely what
// the user typed matches a real company name.
// ============================================

/** Legal suffixes and filler that never help tell two companies apart. */
const NAME_NOISE = new Set([
  'the', 'and', 'inc', 'incorporated', 'corp', 'corporation', 'co', 'company',
  'ltd', 'limited', 'plc', 'llc', 'ag', 'sa', 'nv', 'se', 'pbc', 'public',
  'group', 'holding', 'holdings',
]);

/** Phrases people add to a search: "apple stock", "share price of apple". */
const QUERY_FILLER = /\b(?:stocks?|shares?)(?:\s+price)?(?:\s+of)?\b/gi;

/** "The Coca-Cola Company" → "coca cola" */
export function normalizeName(name: string): string {
  const words = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\.(com|in|io|ai)\b/g, '')
    .replace(/['’.]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  const kept = words.filter((w) => !NAME_NOISE.has(w));
  // A name made only of noise words ("The Limited") is still a name.
  return (kept.length > 0 ? kept : words).join(' ');
}

/** Tidies raw user input for searching: "  Adani  power stock " → "Adani power" */
export function cleanQuery(query: string): string {
  const trimmed = query.trim().replace(/\s+/g, ' ');
  const cleaned = trimmed.replace(QUERY_FILLER, ' ').trim().replace(/\s+/g, ' ');
  return cleaned || trimmed;
}

/**
 * Edit distance that counts a swap of neighbouring letters as one mistake
 * ("telsa" → "tesla"), since that is one of the most common typos.
 */
export function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;

  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

function ratio(a: string, b: string): number {
  const longest = Math.max(a.length, b.length);
  return longest === 0 ? 0 : 1 - editDistance(a, b) / longest;
}

function wordSimilarity(typed: string, actual: string): number {
  // Vowel-less shorthand: "bnk" → "bank", "pwr" → "power"
  const isShorthand = typed.length >= 2 && !/[aeiou]/.test(typed);
  if (isShorthand && typed !== actual && actual.replace(/[aeiou]/g, '') === typed) return 0.9;
  return ratio(typed, actual);
}

/**
 * Similarity between what the user typed and a company name, 0 – 1.
 * 1 means the same name once legal suffixes and punctuation are ignored.
 */
export function nameSimilarity(query: string, name: string): number {
  const q = normalizeName(query);
  const n = normalizeName(name);
  if (!q || !n) return 0;
  if (q === n) return 1;

  // Ignoring spaces catches "cocacola" / "coca cola" and "jp morgan" / "jpmorgan"
  const whole = ratio(q.replace(/ /g, ''), n.replace(/ /g, ''));

  // Word by word, so "tata moters" still matches "Tata Motors Passenger Vehicles"
  const typedWords = q.split(' ');
  const nameWords = n.split(' ');
  let matched = 0;
  let total = 0;
  for (const word of typedWords) {
    let bestIndex = -1;
    let best = 0;
    nameWords.forEach((candidate, i) => {
      const s = wordSimilarity(word, candidate);
      if (s > best) {
        best = s;
        bestIndex = i;
      }
    });
    if (bestIndex >= 0) nameWords.splice(bestIndex, 1); // each word is used once
    matched += best * word.length;
    total += word.length;
  }
  const extraWordPenalty = Math.min(nameWords.length * 0.03, 0.09);

  return Math.max(whole, matched / total - extraWordPenalty);
}
