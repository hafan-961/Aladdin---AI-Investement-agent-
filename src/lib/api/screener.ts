// ============================================
// Alladin – Screener.in reader (Indian stocks)
// ============================================
// Screener has two pages per company: the group accounts (/consolidated/) and
// the parent company on its own. Investors value the whole group, so that page
// is preferred. It is blank or years out of date for companies that do not
// publish group accounts; those use the parent page.
// ============================================

import axios from 'axios';
import { cached } from './page-cache';

const CRORE = 1e7;

export interface ScreenerData {
  url: string;
  price: number | null;
  marketCap: number | null; // rupees
  peRatio: number | null;
  bookValue: number | null;
  dividendYield: number | null; // percent
  roe: number | null; // percent
  eps: number | null; // latest 12 months
  profitMargin: number | null; // percent
  debtToEquity: number | null;
  freeCashFlow: number | null; // rupees, latest financial year
  revenueGrowth: number | null; // fraction, per year
  sector: string | null;
  industry: string | null;
  /** Lenders and insurers: customers' money moves through their cash flow. */
  isFinancial: boolean;
  history: { year: string; revenue: number; netIncome: number; eps: number }[];
}

interface Table {
  periods: string[];
  rows: Map<string, (number | null)[]>;
}

/** Reads the company's figures, or null when Screener has nothing usable. */
export function fetchScreener(ticker: string): Promise<ScreenerData | null> {
  const symbol = ticker.replace(/\.(NS|BO)$/i, '').toUpperCase();
  return cached(`screener:${symbol}`, async () => {
    const base = `https://www.screener.in/company/${encodeURIComponent(symbol)}/`;
    return (await readPage(`${base}consolidated/`)) ?? (await readPage(base));
  });
}

async function readPage(url: string): Promise<ScreenerData | null> {
  try {
    const { data } = await axios.get<string>(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      timeout: 8000,
    });
    return parseScreenerPage(data, url);
  } catch (err) {
    console.error('[Screener] Failed to read:', url, err instanceof Error ? err.message : err);
    return null;
  }
}

/** Turns a company page into figures. Null when they are missing or out of date. */
export function parseScreenerPage(html: string, url: string, now = new Date()): ScreenerData | null {
  const ratios = parseRatios(html);
  const marketCap = ratios.get('Market Cap') ?? null;
  const profitLoss = parseTable(html, 'profit-loss');
  const balance = parseTable(html, 'balance-sheet');
  const cashFlow = parseTable(html, 'cash-flow');

  const years = [...profitLoss.periods, ...balance.periods].map((p) => Number(p.match(/\d{4}/)?.[0] ?? 0));
  const isCurrent = Math.max(0, ...years) >= now.getFullYear() - 1;
  if (!marketCap || !isCurrent) return null;

  const sales = row(profitLoss, 'Sales', 'Revenue');
  const profit = row(profitLoss, 'Net Profit');
  const eps = row(profitLoss, 'EPS');
  const latestSales = latest(sales);
  const latestProfit = latest(profit);

  // Lenders' tables say "Borrowing", everyone else's say "Borrowings"
  const debt = latest(row(balance, 'Borrowing'));
  const equity = (latest(row(balance, 'Equity Capital', 'Share Capital')) ?? 0) + (latest(row(balance, 'Reserves')) ?? 0);
  const freeCashFlow = latest(row(cashFlow, 'Free Cash Flow'));

  const sector = marketLink(html, 'Broad Industry');
  const firstShown = Math.max(0, profitLoss.periods.length - 5);

  return {
    url,
    price: ratios.get('Current Price') ?? null,
    marketCap: marketCap * CRORE,
    peRatio: ratios.get('Stock P/E') ?? null,
    bookValue: ratios.get('Book Value') ?? null,
    dividendYield: ratios.get('Dividend Yield') ?? null,
    roe: ratios.get('ROE') ?? null,
    eps: latest(eps),
    profitMargin: latestSales && latestProfit !== null ? (latestProfit / latestSales) * 100 : null,
    debtToEquity: debt !== null && equity > 0 ? debt / equity : null,
    freeCashFlow: freeCashFlow === null ? null : freeCashFlow * CRORE,
    revenueGrowth: parseSalesGrowth(html),
    sector,
    industry: marketLink(html, 'Industry') ?? sector,
    isFinancial: row(profitLoss, 'Financing Profit').length > 0 || sector === 'Insurance',
    history: profitLoss.periods.slice(firstShown).map((period, i) => ({
      year: period.match(/\d{4}/)?.[0] ?? period, // "Mar 2026" → "2026", "TTM" stays
      revenue: Math.round((sales[firstShown + i] ?? 0) * CRORE),
      netIncome: Math.round((profit[firstShown + i] ?? 0) * CRORE),
      eps: eps[firstShown + i] ?? 0,
    })),
  };
}

function toText(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function toNumber(text: string): number | null {
  const value = parseFloat(text.replace(/[^\d.-]/g, ''));
  return Number.isNaN(value) ? null : value;
}

function parseRatios(html: string): Map<string, number | null> {
  const ratios = new Map<string, number | null>();
  const item = /<li class="flex flex-space-between"[^>]*>[\s\S]*?<span class="name">([\s\S]*?)<\/span>[\s\S]*?<span class="number">([\s\S]*?)<\/span>/g;
  for (const [, name, value] of html.matchAll(item)) ratios.set(toText(name), toNumber(toText(value)));
  return ratios;
}

function parseTable(html: string, sectionId: string): Table {
  const table: Table = { periods: [], rows: new Map() };
  const section = html.indexOf(`id="${sectionId}"`);
  const start = section === -1 ? -1 : html.indexOf('<table', section);
  if (start === -1) return table;
  const tableHtml = html.slice(start, html.indexOf('</table>', start));

  table.periods = [...tableHtml.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => toText(m[1])).filter(Boolean);
  for (const [, rowHtml] of tableHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const [label, ...cells] = [...rowHtml.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => toText(m[1]));
    if (label) table.rows.set(label, cells.map(toNumber));
  }
  return table;
}

/** Finds a row by the start of its label, skipping the "Sales growth" helper row. */
function row(table: Table, ...labels: string[]): (number | null)[] {
  for (const [name, values] of table.rows) {
    if (!name.endsWith('growth') && labels.some((label) => name.startsWith(label))) return values;
  }
  return [];
}

function latest(values: (number | null)[]): number | null {
  return values.at(-1) ?? null;
}

/** Yearly sales growth over 3 years, or the last 12 months for newer companies. */
function parseSalesGrowth(html: string): number | null {
  const table = html.match(/Compounded Sales Growth[\s\S]*?<\/table>/)?.[0];
  if (!table) return null;
  const text = toText(table);
  const percent = text.match(/3 Years:\s*(-?[\d.]+)\s*%/)?.[1] ?? text.match(/TTM:\s*(-?[\d.]+)\s*%/)?.[1];
  return percent === undefined ? null : Number(percent) / 100;
}

function marketLink(html: string, title: string): string | null {
  const link = html.match(new RegExp(`<a[^>]*href="/market/[^"]*"[^>]*title="${title}"[^>]*>([\\s\\S]*?)</a>`));
  return link ? toText(link[1]) : null;
}
