// ============================================
// Alladin – Interest Rates, Inflation & Growth
// ============================================
// Published figures from central banks, the OECD, the World Bank and Yahoo.
// None of them need an API key. A figure that cannot be loaded is left out.
// ============================================

import axios from 'axios';
import type { GeopoliticsAnalysis } from '../agents/state';
import { cached } from './page-cache';

type Indicator = GeopoliticsAnalysis['macroIndicators'][number];

/** A published figure and the period it covers, e.g. 6.09 for "Oct 2026". */
interface Figure {
  value: number;
  period: string;
}

const SIX_HOURS = 6 * 60 * 60 * 1000;
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; AladdinResearchApp/1.0)' };
const OECD = 'https://sdmx.oecd.org/public/rest/data';

// ============================================
// Bond yield for the Graham formula
// ============================================

export interface BondYield {
  value: number; // percent
  label: string;
}

/**
 * The yield a safe bond pays in the stock's own currency. Graham divides by it,
 * because shares are worth less when bonds pay more.
 */
export async function fetchBondYield(currency = 'USD'): Promise<BondYield> {
  if (currency === 'INR') {
    // No free source publishes India's AAA corporate yield, so this is the government bond
    const live = await indiaBondYield();
    return live
      ? { value: live.value, label: `India 10-year government bond, ${live.period}` }
      : { value: 7.28, label: 'India 10-year government bond, Nov 2026' };
  }

  const fixed = parseFloat(process.env.CORPORATE_BOND_YIELD ?? '');
  if (fixed > 0) return { value: fixed, label: 'AAA corporate bonds, set in CORPORATE_BOND_YIELD' };

  const live = await usCorporateYield();
  return live
    ? { value: live.value, label: `US AAA corporate bonds, ${live.period}` }
    : { value: 6.06, label: 'US AAA corporate bonds, Nov 2026' };
}

// ============================================
// Indicators shown in the report
// ============================================

export async function fetchMacroIndicators(country: string): Promise<Indicator[]> {
  const indicators = country === 'India' ? await indiaIndicators() : await usIndicators();
  return indicators.filter((i): i is Indicator => i !== null);
}

async function usIndicators(): Promise<(Indicator | null)[]> {
  const [fedFunds, inflation, treasury, growth, vix] = await Promise.all([
    fedFundsRange(), consumerInflation('USA'), yahooPrice('^TNX'), gdpGrowth('US'), yahooPrice('^VIX'),
  ]);
  return [
    fedFunds && { name: 'Fed Funds Rate', value: fedFunds, impact: RATE_IMPACT },
    inflation && percent('US CPI Inflation', inflation, inflationImpact(inflation.value, 2, 2, "the Fed's 2% target")),
    treasury && { name: 'US 10Y Treasury Yield', value: `${treasury.toFixed(2)}%`, impact: BOND_IMPACT },
    growth && percent('US GDP Growth', growth, growthImpact(growth.value, 2)),
    vix && { name: 'VIX (Volatility Index)', value: vix.toFixed(1), impact: volatilityImpact(vix) },
  ].map((i) => i || null);
}

async function indiaIndicators(): Promise<(Indicator | null)[]> {
  const [repo, inflation, bond, growth, rupee] = await Promise.all([
    rbiRepoRate(), consumerInflation('IND'), indiaBondYield(), gdpGrowth('IN'), yahooPrice('INR=X'),
  ]);
  return [
    repo && { name: 'RBI Repo Rate', value: `${repo.toFixed(2)}%`, impact: RATE_IMPACT },
    inflation && percent('India CPI Inflation', inflation, inflationImpact(inflation.value, 2, 6, "the RBI's 2–6% range")),
    bond && percent('India 10Y Bond Yield', bond, BOND_IMPACT),
    growth && percent('India GDP Growth', growth, growthImpact(growth.value, 5)),
    rupee && {
      name: 'INR/USD Exchange Rate',
      value: `₹${rupee.toFixed(2)}`,
      impact: 'A weaker rupee helps exporters and raises import costs',
    },
  ].map((i) => i || null);
}

const RATE_IMPACT = 'Sets borrowing costs; higher rates lower the value of future profits';
const BOND_IMPACT = 'What a safe bond pays; shares need to offer more than this';

function percent(name: string, figure: Figure, impact: string): Indicator {
  return { name, value: `${figure.value.toFixed(1)}% (${figure.period})`, impact };
}

function inflationImpact(value: number, low: number, high: number, target: string): string {
  if (value > high) return `Above ${target}; makes interest rate cuts less likely`;
  if (value < low) return `Below ${target}; leaves room for interest rate cuts`;
  return `Within ${target}`;
}

function growthImpact(value: number, solid: number): string {
  if (value < 0) return 'The economy is shrinking, which weighs on company earnings';
  return value >= solid ? 'Solid growth supports company earnings' : 'Slow growth limits company earnings';
}

function volatilityImpact(value: number): string {
  if (value < 15) return 'Markets are calm';
  return value <= 25 ? 'Normal level of market nervousness' : 'Markets are nervous; expect large price swings';
}

// ============================================
// Sources
// ============================================

function load<T>(key: string, read: () => Promise<T | null>): Promise<T | null> {
  return cached(`macro:${key}`, async () => {
    try {
      return await read();
    } catch (err) {
      console.error(`[Macro] ${key} unavailable:`, err instanceof Error ? err.message : err);
      return null;
    }
  }, SIX_HOURS);
}

async function getText(url: string): Promise<string> {
  const { data } = await axios.get<string>(url, { headers: HEADERS, timeout: 8000, responseType: 'text' });
  return data;
}

/** "2026-10" → "Oct 2026" */
function monthLabel(date: string): string {
  return new Date(`${date.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short', year: 'numeric', timeZone: 'UTC',
  });
}

function toFigure(value: string | undefined, date: string | undefined): Figure | null {
  const number = parseFloat(value ?? '');
  return Number.isFinite(number) && date ? { value: number, period: monthLabel(date) } : null;
}

/** Latest value of an OECD series. Columns are looked up by name. */
async function oecdLatest(path: string, area: string): Promise<Figure | null> {
  const [header, ...rows] = (await getText(`${OECD}/${path}?lastNObservations=1&format=csvfile`)).trim().split(/\r?\n/);
  const columns = header.split(',');
  const row = rows.map((r) => r.split(',')).find((r) => r[columns.indexOf('REF_AREA')] === area);
  return row ? toFigure(row[columns.indexOf('OBS_VALUE')], row[columns.indexOf('TIME_PERIOD')]) : null;
}

const consumerInflation = (area: 'USA' | 'IND') =>
  load(`inflation ${area}`, () => oecdLatest(`OECD.SDD.TPS,DSD_PRICES@DF_PRICES_ALL,1.0/${area}.M.N.CPI.PA._T.N.GY`, area));

const indiaBondYield = () =>
  load('India bond yield', () => oecdLatest('OECD.SDD.STES,DSD_STES@DF_FINMARK,4.0/IND.M.IRLT.PA.....', 'IND'));

/** Moody's AAA corporate bond yield, published monthly by the St. Louis Fed. */
const usCorporateYield = () =>
  load('US corporate bond yield', async () => {
    const start = `${new Date().getFullYear() - 1}-07-01`;
    const csv = await getText(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=AAA&cosd=${start}`);
    const [date, value] = csv.trim().split(/\r?\n/).filter((line) => /^\d{4}-\d\d-\d\d,\d/.test(line)).at(-1)?.split(',') ?? [];
    return toFigure(value, date);
  });

const fedFundsRange = () =>
  load('Fed funds rate', async () => {
    const { data } = await axios.get('https://markets.newyorkfed.org/api/rates/unsecured/effr/last/1.json', { headers: HEADERS, timeout: 8000 });
    const { targetRateFrom: from, targetRateTo: to } = data.refRates[0];
    return typeof from === 'number' && typeof to === 'number' ? `${from.toFixed(2)}–${to.toFixed(2)}%` : null;
  });

/** The RBI lists its current rates on its home page. */
const rbiRepoRate = () =>
  load('RBI repo rate', async () => {
    const page = (await getText('https://www.rbi.org.in/')).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    const rate = parseFloat(page.match(/Policy Repo Rate\s*:?\s*([\d.]+)\s*%/)?.[1] ?? '');
    return rate > 0 ? rate : null;
  });

const gdpGrowth = (country: 'US' | 'IN') =>
  load(`GDP growth ${country}`, async (): Promise<Figure | null> => {
    const { data } = await axios.get(
      `https://api.worldbank.org/v2/country/${country}/indicator/NY.GDP.MKTP.KD.ZG?format=json&per_page=5`,
      { headers: HEADERS, timeout: 8000 }
    );
    const years: { date: string; value: number | null }[] = data[1];
    const latest = years.find((y) => y.value !== null);
    return latest ? { value: latest.value!, period: latest.date } : null;
  });

const yahooPrice = (symbol: string) =>
  load(symbol, async () => {
    const { data } = await axios.get(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=1d`,
      { headers: HEADERS, timeout: 8000 }
    );
    const price = data.chart.result[0].meta.regularMarketPrice;
    return typeof price === 'number' ? price : null;
  });
