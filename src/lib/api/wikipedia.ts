// ============================================
// Alladin – Company Facts from Wikipedia & Wikidata
// ============================================
// Private companies publish no accounts, but many have a Wikipedia article and
// a Wikidata record. Only an article about a business with the same name counts.
// ============================================

import axios from 'axios';
import type { PrivateCompanyFact } from '../agents/state';
import { nameSimilarity, normalizeName } from '../fuzzy';
import { cached } from './page-cache';

const HEADERS = { 'User-Agent': 'AladdinResearchApp/1.0' };
const SAME_COMPANY = 0.85;

const BUSINESS_WORDS =
  /\b(compan(?:y|ies)|corporation|conglomerate|firm|start-?up|manufacturer|brokerage|broker|retailer|bank|insurer|platform|business|enterprise|chain|brand|developer|producer|maker|provider|operator|airline|exchange|publisher|studio|marketplace|cooperative|service|services)\b/i;

export interface WikipediaCompany {
  name: string;
  overview: string;
  url: string;
  facts: PrivateCompanyFact[];
}

interface Page {
  title: string;
  index: number;
  description?: string;
  extract?: string;
  fullurl: string;
  pageprops?: { wikibase_item?: string };
}

const ONE_DAY = 24 * 60 * 60 * 1000;

/** `company` is null when there is no article; `failed` tells that apart from an outage. */
export async function findOnWikipedia(name: string): Promise<{ company: WikipediaCompany | null; failed: boolean }> {
  const answer = await cached(`wikipedia:${normalizeName(name)}`, async () => {
    try {
      return { company: await lookUp(name) };
    } catch (err) {
      console.error('[Wikipedia] Lookup failed:', err instanceof Error ? err.message : err);
      return null;
    }
  }, ONE_DAY);
  return { company: answer?.company ?? null, failed: answer === null };
}

async function lookUp(name: string): Promise<WikipediaCompany | null> {
  const query = await getJson('https://en.wikipedia.org/w/api.php', {
    action: 'query', format: 'json', generator: 'search', gsrsearch: `${name} company`, gsrlimit: 5,
    prop: 'description|extracts|pageprops|info', inprop: 'url', ppprop: 'wikibase_item',
    exintro: 1, explaintext: 1, exsentences: 3, exlimit: 5,
  });
  const pages = Object.values((query.query?.pages ?? {}) as Record<string, Page>).sort((a, b) => a.index - b.index);
  const page = pages.find((p) =>
    nameSimilarity(name, withoutQualifier(p.title)) >= SAME_COMPANY &&
    BUSINESS_WORDS.test(`${p.title} ${p.description ?? ''} ${p.extract?.split('. ')[0] ?? ''}`)
  );
  if (!page?.extract) return null;

  const item = page.pageprops?.wikibase_item;
  return {
    name: withoutQualifier(page.title),
    overview: page.extract.trim(),
    url: page.fullurl,
    facts: item ? await readFacts(item).catch((err) => {
      console.error('[Wikidata] Facts unavailable:', err instanceof Error ? err.message : err);
      return [];
    }) : [],
  };
}

/** The APIs answer 200 with an `error` field when they are overloaded. */
async function getJson(url: string, params: Record<string, string | number>) {
  const { data } = await axios.get(url, { headers: HEADERS, timeout: 8000, params });
  if (data.error) throw new Error(data.error.info ?? data.error.code);
  return data;
}

/** "Nothing (company)" → "Nothing" */
function withoutQualifier(title: string): string {
  return title.replace(/\s*\([^)]*\)\s*$/, '');
}

// ============================================
// Wikidata
// ============================================

interface Statement {
  rank: 'preferred' | 'normal' | 'deprecated';
  mainsnak: { datavalue?: { value: unknown } };
  qualifiers?: Record<string, { datavalue?: { value: unknown } }[]>;
}

const POINT_IN_TIME = 'P585';
const END_TIME = 'P582';

async function readFacts(item: string): Promise<PrivateCompanyFact[]> {
  const claims: Record<string, Statement[]> = (await wikidata(item, 'claims'))[item]?.claims ?? {};

  const ids = (property: string, limit: number) =>
    current(claims[property]).map((s) => (s.mainsnak.datavalue?.value as { id?: string })?.id).filter((id) => !!id).slice(0, limit) as string[];
  const groups = {
    headquarters: ids('P159', 1), country: ids('P17', 1), industry: ids('P452', 3),
    founders: ids('P112', 4), ceo: ids('P169', 1), parent: ids('P749', 1),
  };
  const employees = latestAmount(claims.P1128);
  const revenue = latestAmount(claims.P2139);

  const wanted = [...new Set([...Object.values(groups).flat(), ...(revenue?.unit ? [revenue.unit] : [])])];
  const entities = wanted.length > 0 ? await wikidata(wanted.join('|'), 'labels') : {};
  const label = (id: string) => entities[id]?.labels?.en?.value;
  const labels = (list: string[]) => list.map(label).filter(Boolean).join(', ');

  const founded = (current(claims.P571)[0]?.mainsnak.datavalue?.value as { time?: string })?.time?.match(/^\+(\d{4})/)?.[1];
  const website = current(claims.P856)[0]?.mainsnak.datavalue?.value;
  const inYear = (year: string | null) => (year ? ` (${year})` : '');

  const facts: [string, string | undefined][] = [
    ['Headquarters', [labels(groups.headquarters), labels(groups.country)].filter(Boolean).join(', ')],
    ['Industry', labels(groups.industry)],
    ['Founded', founded],
    ['Founders', labels(groups.founders)],
    ['Chief executive', labels(groups.ceo)],
    ['Parent company', labels(groups.parent)],
    ['Employees', employees ? `${employees.value.toLocaleString('en-US')}${inYear(employees.year)}` : undefined],
    // An amount without its currency would be misleading
    ['Revenue', revenue?.unit && label(revenue.unit) ? `${revenue.value.toLocaleString('en-US')} ${label(revenue.unit)}${inYear(revenue.year)}` : undefined],
    ['Website', typeof website === 'string' ? website : undefined],
  ];
  const url = `https://www.wikidata.org/wiki/${item}`;
  return facts.flatMap(([name, value]) => (value ? [{ label: name, value, source: 'Wikidata', url }] : []));
}

type Entities = Record<string, { claims?: Record<string, Statement[]>; labels?: Record<string, { value: string }> }>;

async function wikidata(ids: string, props: 'claims' | 'labels'): Promise<Entities> {
  const data = await getJson('https://www.wikidata.org/w/api.php', {
    action: 'wbgetentities', format: 'json', ids, props, languages: 'en',
  });
  return data.entities ?? {};
}

/** Statements that still hold: preferred ones if marked, never ended or withdrawn ones. */
function current(statements: Statement[] = []): Statement[] {
  const valid = statements.filter((s) => s.rank !== 'deprecated' && !s.qualifiers?.[END_TIME]);
  const preferred = valid.filter((s) => s.rank === 'preferred');
  return preferred.length > 0 ? preferred : valid;
}

function latestAmount(statements: Statement[] | undefined): { value: number; unit: string | null; year: string | null } | null {
  const amounts = current(statements).flatMap((s) => {
    const { amount, unit } = (s.mainsnak.datavalue?.value ?? {}) as { amount?: string; unit?: string };
    const time = (s.qualifiers?.[POINT_IN_TIME]?.[0]?.datavalue?.value as { time?: string })?.time;
    const value = Number(amount);
    return amount && value > 0
      ? [{ value, unit: unit?.match(/Q\d+$/)?.[0] ?? null, year: time?.match(/^\+(\d{4})/)?.[1] ?? null }]
      : [];
  });
  return amounts.sort((a, b) => (b.year ?? '').localeCompare(a.year ?? ''))[0] ?? null;
}
