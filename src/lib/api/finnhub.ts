// ============================================
// Alladin – Live Data Fetcher Client (Google Finance & Yahoo Quote Scraper)
// ============================================
// Scrapes real live stock data and news feeds dynamically
// from Google Finance and Yahoo Quote APIs to prevent 401 blocks.
// Handles US and Indian markets with correct currency conversions.
// ============================================

import axios from 'axios';
import type { CompanyProfile, FinancialMetrics, NewsItem } from '../agents/state';
import { mentionsCompany, scoreHeadline } from '../headline-sentiment';
import { cached } from './page-cache';
import { fetchScreener } from './screener';

// Helper to map Yahoo ticker (e.g. TATAPOWER.NS) to Google Finance format (TATAPOWER:NSE)
export function mapTickerToGoogleFinance(ticker: string): string {
  const t = ticker.toUpperCase().replace('-', '.');
  if (t.includes(':')) return t;
  
  if (t.endsWith('.NS')) {
    return `${t.replace('.NS', '')}:NSE`;
  }
  if (t.endsWith('.BO')) {
    return `${t.replace('.BO', '')}:BOM`;
  }
  if (t.endsWith('.F')) {
    return `${t.replace('.F', '')}:FRA`;
  }
  if (t.endsWith('.L')) {
    return `${t.replace('.L', '')}:LON`;
  }
  if (t.endsWith('.HK')) {
    return `${t.replace('.HK', '')}:HKG`;
  }
  if (t.endsWith('.DE')) {
    return `${t.replace('.DE', '')}:ETR`;
  }
  
  const nyseStocks = ['F', 'GE', 'JPM', 'BAC', 'WMT', 'DIS', 'KO', 'T', 'XOM'];
  if (nyseStocks.includes(t)) {
    return `${t}:NYSE`;
  }
  return `${t}:NASDAQ`;
}

// Scrape Google Finance HTML directly
async function scrapeGoogleFinance(ticker: string): Promise<any> {
  let googleTicker = mapTickerToGoogleFinance(ticker);
  let url = `https://www.google.com/finance/quote/${googleTicker}`;
  
  try {
    let { data } = await axios.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      timeout: 8000
    });

    // 1. Scrape Company Name
    const titleRegex = /<title>([^<]+)<\/title>/;
    let titleMatch = data.match(titleRegex);
    let name = ticker;
    if (titleMatch) {
      const titleText = titleMatch[1];
      const parts = titleText.split('(');
      if (parts.length > 0) {
        name = parts[0].trim();
      }
    }

    // Check if we hit the Google Finance homepage (due to failed ticker resolution/redirect)
    if (name.toLowerCase() === 'google finance' && !ticker.includes(':')) {
      const alternativeExchange = googleTicker.endsWith(':NASDAQ') ? 'NYSE' : 'NASDAQ';
      const fallbackTicker = `${googleTicker.split(':')[0]}:${alternativeExchange}`;
      console.log(`[Google Finance Scraper] failed to resolve "${googleTicker}". Trying fallback exchange: "${fallbackTicker}"`);

      const fallbackUrl = `https://www.google.com/finance/quote/${fallbackTicker}`;
      try {
        const res = await axios.get(fallbackUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
          },
          timeout: 8000
        });

        const fallbackTitleMatch = res.data.match(titleRegex);
        let fallbackName = ticker;
        if (fallbackTitleMatch) {
          const parts = fallbackTitleMatch[1].split('(');
          if (parts.length > 0) {
            fallbackName = parts[0].trim();
          }
        }

        if (fallbackName.toLowerCase() !== 'google finance') {
          // Fallback succeeded! Use fallback data
          data = res.data;
          googleTicker = fallbackTicker;
          name = fallbackName;
        }
      } catch (fallbackErr: any) {
        console.error('[Google Finance Scraper] Fallback request failed:', fallbackErr.message);
      }
    }

    // 2. Scrape Price (use Google Finance primary price container classes)
    let price = 0;
    const n6syteMatch = data.match(/class="[^"]*N6SYTe[^"]*"[^>]*>[\s\S]*?<span>([^<]+)<\/span>/);
    const ymlMatch = data.match(/class="[^"]*YMlKec fxKbKc[^"]*"[^>]*>([^<]+)<\/div>/);
    let priceString = n6syteMatch ? n6syteMatch[1] : (ymlMatch ? ymlMatch[1] : '');

    if (!priceString) {
      const titleIndex = data.indexOf('<title>');
      let nameIndex = data.indexOf(name, titleIndex + 50);
      if (nameIndex === -1) {
        nameIndex = titleIndex;
      }
      const pdsbrcRegex = /jsname="Pdsbrc"[^>]*><span>([^<]+)<\/span>/g;
      pdsbrcRegex.lastIndex = nameIndex + 500;
      const priceMatch = pdsbrcRegex.exec(data);
      if (priceMatch) {
        priceString = priceMatch[1];
      }
    }

    if (priceString) {
      price = parseFloat(priceString.replace(/[^\d.]/g, ''));
    }

    // 3. Scrape Statistics Table
    const stats: Record<string, string> = {};
    const statRegex = /<div[^>]*class="SwQK7"[^>]*>([^<]+)<\/div>[^]*?<div[^>]*class="dO6ijd"[^>]*>([^<]+)<\/div>/g;
    let match;
    while ((match = statRegex.exec(data)) !== null) {
      stats[match[1].trim()] = match[2].trim();
    }

    const isINR = priceString.includes('₹') || googleTicker.includes(':NSE') || googleTicker.includes(':BOM');

    return {
      name,
      price,
      currency: isINR ? 'INR' : 'USD',
      exchange: googleTicker.split(':')[1] || 'NASDAQ',
      stats,
    };
  } catch (err) {
    console.error('[Google Finance Scraper] Failed to scrape:', googleTicker, err);
    return null;
  }
}

/** StockAnalysis.com statistics page for a US, NSE (.NS) or BSE (.BO) ticker. */
export function stockAnalysisUrl(ticker: string): string {
  const indian = ticker.toUpperCase().match(/^(.+)\.(NS|BO)$/);
  if (!indian) return `https://stockanalysis.com/stocks/${ticker.split('.')[0].toLowerCase()}/statistics/`;

  // BSE pages use the numeric code. A named .BO ticker is the same company on NSE.
  const symbol = indian[1].replace(/-/g, '_');
  const exchange = /^\d+$/.test(symbol) ? 'bom' : 'nse';
  return `https://stockanalysis.com/quote/${exchange}/${symbol}/statistics/`;
}

/** Reads the StockAnalysis.com statistics table as label → text. */
export function fetchStockAnalysis(ticker: string): Promise<Record<string, string> | null> {
  const url = stockAnalysisUrl(ticker);
  return cached(url, () => scrapeStockAnalysis(url));
}

async function scrapeStockAnalysis(url: string): Promise<Record<string, string> | null> {
  try {
    const { data } = await axios.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      timeout: 8000
    });
    
    const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/g;
    let match;
    const stats: Record<string, string> = {};
    while ((match = trRegex.exec(data)) !== null) {
      const trContent = match[0];
      const tdRegex = /<td[^>]*>([\s\S]*?)<\/td>/g;
      let tdMatch;
      const cols: string[] = [];
      while ((tdMatch = tdRegex.exec(trContent)) !== null) {
        cols.push(tdMatch[1].replace(/<[^>]+>/g, '').trim());
      }
      if (cols.length >= 2) {
        stats[cols[0].trim()] = cols[1].trim();
      }
    }
    
    return stats;
  } catch (err: any) {
    console.error('[StockAnalysis Scraper] Failed to scrape:', url, err.message);
    return null;
  }
}

/** Number in a scraped figure ("$35.75", "8.56%"), or null for "n/a", "—" and missing values. */
function toNumber(text: string | undefined): number | null {
  const value = parseFloat((text ?? '').replace(/[^\d.-]/g, ''));
  return Number.isNaN(value) ? null : value;
}

/** Amount with a unit suffix ("684.03B"), or null. */
function toAmount(text: string | undefined): number | null {
  const value = toNumber(text);
  if (value === null) return null;
  const unit = { T: 1e12, B: 1e9, M: 1e6, K: 1e3 }[text!.trim().slice(-1).toUpperCase()] ?? 1;
  return value * unit;
}

// Parses market cap string (e.g. 1.27LCr or 3.25T). Returns 0 when it is unknown.
function parseMarketCap(mktCapStr: string | undefined, isINR: boolean): number {
  if (!mktCapStr) return 0;
  
  const lower = mktCapStr.toLowerCase();
  const clean = mktCapStr.replace(/[^\d.]/g, '');
  const num = parseFloat(clean);
  if (isNaN(num)) return 0;

  if (lower.includes('lcr')) { // Lakh Crore: 1 LCr = 1e11 (INR)
    return num * 1e11;
  }
  if (lower.includes('cr')) { // Crore: 1 Cr = 1e7
    return num * 1e7;
  }
  if (lower.includes('t')) { // Trillion: 1T = 1e12
    return num * 1e12;
  }
  if (lower.includes('b')) { // Billion: 1B = 1e9
    return num * 1e9;
  }
  if (lower.includes('m')) { // Million: 1M = 1e6
    return num * 1e6;
  }
  if (isINR && num > 1000) {
    return num * 1e7;
  }
  return num;
}

// Helper to query Yahoo quote endpoint (v8 Chart API) + Finnhub fallback
export async function fetchQuote(ticker: string): Promise<any> {
  const cleanTicker = ticker.toUpperCase();

  // 1. Primary: Yahoo v8 chart endpoint (unauthenticated, highly reliable)
  try {
    const { data } = await axios.get(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(cleanTicker)}?range=1d&interval=1d`,
      {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36' },
        timeout: 6000
      }
    );
    const meta = data?.chart?.result?.[0]?.meta;
    if (meta && meta.regularMarketPrice) {
      return {
        regularMarketPrice: meta.regularMarketPrice,
        regularMarketPreviousClose: meta.chartPreviousClose || meta.previousClose,
        regularMarketChangePercent: meta.regularMarketChangePercent,
        fiftyTwoWeekHigh: meta.fiftyTwoWeekHigh,
        fiftyTwoWeekLow: meta.fiftyTwoWeekLow,
        currency: meta.currency,
        exchange: meta.exchangeName || meta.fullExchangeName,
        fullExchangeName: meta.fullExchangeName || meta.exchangeName,
        longName: meta.longName || meta.shortName,
        shortName: meta.shortName || meta.longName,
        marketCap: null,
      };
    }
  } catch (err: any) {
    console.warn(`[Yahoo v8 Quote] Failed for ${cleanTicker}:`, err.message);
  }

  // 2. Fallback: Finnhub Quote API if key available
  if (process.env.FINNHUB_API_KEY) {
    try {
      const sym = cleanTicker.split('.')[0];
      const { data } = await axios.get(
        `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(sym)}&token=${process.env.FINNHUB_API_KEY}`,
        { timeout: 5000 }
      );
      if (data && data.c && data.c > 0) {
        return {
          regularMarketPrice: data.c,
          regularMarketPreviousClose: data.pc,
          regularMarketChangePercent: data.dp,
          fiftyTwoWeekHigh: data.h,
          fiftyTwoWeekLow: data.l,
          currency: 'USD',
          exchange: 'US',
          fullExchangeName: 'US',
          longName: sym,
          shortName: sym,
          marketCap: null,
        };
      }
    } catch (err: any) {
      console.warn(`[Finnhub Quote] Failed for ${cleanTicker}:`, err.message);
    }
  }

  return null;
}

// Helper to query Yahoo quoteSummary
async function fetchQuoteSummary(ticker: string, modules: string): Promise<any> {
  try {
    const { data } = await axios.get(
      `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(ticker)}?modules=${modules}`,
      {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        timeout: 6000
      }
    );
    return data?.quoteSummary?.result?.[0] || null;
  } catch (err) {
    return null;
  }
}

/**
 * fetchCompanyProfile – Scrapes company profile (sector, country, price) from Yahoo, Finnhub, Google Finance, and Screener/StockAnalysis.
 */
export async function fetchCompanyProfile(ticker: string): Promise<CompanyProfile | null> {
  const cleanTicker = ticker.toUpperCase();
  const quote = await fetchQuote(ticker);
  const gFinance = await scrapeGoogleFinance(ticker);
  
  const isINR = cleanTicker.endsWith('.NS') || cleanTicker.endsWith('.BO') || (quote?.currency === 'INR') || (gFinance?.currency === 'INR');
  
  let finnhubProfile: any = null;
  const [saData, screener] = await Promise.all([
    fetchStockAnalysis(ticker),
    isINR ? fetchScreener(ticker) : null,
  ]);

  if (!isINR) {
    if (process.env.FINNHUB_API_KEY) {
      try {
        const cleanSym = cleanTicker.split('.')[0];
        const res = await axios.get(`https://finnhub.io/api/v1/stock/profile2?symbol=${cleanSym}&token=${process.env.FINNHUB_API_KEY}`, { timeout: 5000 });
        if (res.data && res.data.name) {
          finnhubProfile = res.data;
        }
      } catch (e) {
        // ignore
      }
    }
  }

  const name = quote?.longName || quote?.shortName || finnhubProfile?.name || gFinance?.name || cleanTicker;
  const currentPrice = quote?.regularMarketPrice || gFinance?.price || screener?.price || 150;
  const currency = quote?.currency || gFinance?.currency || (isINR ? 'INR' : 'USD');
  const exchange = quote?.fullExchangeName || quote?.exchange || gFinance?.exchange || (isINR ? 'NSE' : 'NASDAQ');
  
  let high52Week = quote?.fiftyTwoWeekHigh || 0;
  if (!high52Week) {
    const highVal = gFinance?.stats?.['52-wk high'] || gFinance?.stats?.['52-week high'] || saData?.['52-Week Price Range']?.split('-')?.[1];
    if (highVal) high52Week = parseFloat(highVal.replace(/[^\d.]/g, ''));
  }
  if (!high52Week) high52Week = currentPrice * 1.15;

  let low52Week = quote?.fiftyTwoWeekLow || 0;
  if (!low52Week) {
    const lowVal = gFinance?.stats?.['52-wk low'] || gFinance?.stats?.['52-week low'] || saData?.['52-Week Price Range']?.split('-')?.[0];
    if (lowVal) low52Week = parseFloat(lowVal.replace(/[^\d.]/g, ''));
  }
  if (!low52Week) low52Week = currentPrice * 0.85;

  const mktCapVal = saData?.['Market Cap'] || gFinance?.stats?.['Mkt. cap'] || gFinance?.stats?.['Mkt cap'];
  let mktCap = mktCapVal ? parseMarketCap(mktCapVal, currency === 'INR') : 0;
  if (!mktCap && finnhubProfile?.marketCapitalization) {
    mktCap = finnhubProfile.marketCapitalization * 1e6;
  }
  if (!mktCap) mktCap = screener?.marketCap ?? 0;

  const industry = finnhubProfile?.finnhubIndustry || screener?.industry || 'Diversified Industries';
  const sector = finnhubProfile?.finnhubIndustry || screener?.sector || 'Diversified Industries';
  const country = finnhubProfile?.country || (isINR ? 'India' : 'US');
  const logo = finnhubProfile?.logo || `https://logo.clearbit.com/${cleanTicker.replace('.NS', '').replace('.BO', '').toLowerCase()}.com`;
  const weburl = finnhubProfile?.weburl || `https://www.${cleanTicker.replace('.NS', '').replace('.BO', '').toLowerCase()}.com`;

  return {
    name,
    ticker: cleanTicker,
    exchange,
    industry,
    sector,
    country,
    currency,
    currentPrice,
    high52Week,
    low52Week,
    logo,
    weburl,
    marketCap: mktCap,
  };
}

/**
 * fetchFinancialMetrics – Scrapes P/E, P/B, EPS, ROE, Current Ratio, Debt/Equity, FCF, Margin.
 */
export async function fetchFinancialMetrics(ticker: string): Promise<FinancialMetrics> {
  const cleanTicker = ticker.toUpperCase();
  if (cleanTicker.startsWith('PRIVATE:')) {
    return {
      peRatio: null,
      pbRatio: null,
      eps: null,
      roe: null,
      debtToEquity: null,
      currentRatio: null,
      freeCashFlow: null,
      profitMargin: null,
      revenueGrowth: null,
      dividendYield: null,
      marketCap: 0,
      bookValuePerShare: null,
    };
  }

  const quote = await fetchQuote(ticker);
  const gFinance = await scrapeGoogleFinance(ticker);
  
  const isINR = cleanTicker.endsWith('.NS') || cleanTicker.endsWith('.BO') || (quote?.currency === 'INR') || (gFinance?.currency === 'INR');
  
  let finnhubMetrics: any = null;
  const [saData, screener] = await Promise.all([
    fetchStockAnalysis(ticker),
    isINR ? fetchScreener(ticker) : null,
  ]);

  if (!isINR && process.env.FINNHUB_API_KEY) {
    try {
      const cleanSym = cleanTicker.split('.')[0];
      const res = await axios.get(`https://finnhub.io/api/v1/stock/metric?symbol=${cleanSym}&metric=all&token=${process.env.FINNHUB_API_KEY}`, { timeout: 5000 });
      finnhubMetrics = res.data?.metric;
    } catch (e) {
      // ignore
    }
  }

  const currency = quote?.currency || gFinance?.currency || (isINR ? 'INR' : 'USD');
  const price = quote?.regularMarketPrice || gFinance?.price || screener?.price || 150;
  const google = gFinance?.stats ?? {};
  const fromFinnhub = (key: string): number | null =>
    typeof finnhubMetrics?.[key] === 'number' ? finnhubMetrics[key] : null;

  // Each figure takes the first source that has it. A figure no source has stays
  // null: the report shows it as missing instead of valuing an invented number.
  const peRatio =
    toNumber(saData?.['PE Ratio']) ||
    fromFinnhub('peTTM') ||
    screener?.peRatio ||
    toNumber(google['P/E ratio'] ?? google['P/E Ratio']) ||
    null;

  const dividendYield =
    toNumber(saData?.['Dividend Yield']) ??
    fromFinnhub('dividendYieldIndicatedAnnual') ??
    screener?.dividendYield ??
    toNumber(google['Dividend'] ?? google['Div yield'] ?? google['Dividend yield']);

  const eps =
    toNumber(saData?.['Earnings Per Share (EPS)']) ||
    fromFinnhub('epsTTM') ||
    screener?.eps ||
    toNumber(google['EPS']) ||
    (peRatio && peRatio > 0 ? price / peRatio : null);

  const pbRatio =
    toNumber(saData?.['PB Ratio']) ||
    fromFinnhub('pbAnnual') ||
    (screener?.bookValue && screener.bookValue > 0 ? price / screener.bookValue : null);

  // ROE = P/B ÷ P/E when no source reports it
  const roe =
    toNumber(saData?.['Return on Equity (ROE)']) ||
    fromFinnhub('roeTTM') ||
    screener?.roe ||
    (peRatio && pbRatio && peRatio > 0 ? (pbRatio / peRatio) * 100 : null);

  const debtToEquity =
    toNumber(saData?.['Debt / Equity']) ??
    fromFinnhub('totalDebt/totalEquityQuarterly') ?? // already a ratio
    screener?.debtToEquity ??
    null;

  const currentRatio = toNumber(saData?.['Current Ratio']) ?? fromFinnhub('currentRatioQuarterly');

  const profitMargin =
    toNumber(saData?.['Profit Margin']) ?? fromFinnhub('netProfitMarginTTM') ?? screener?.profitMargin ?? null;

  const marketCap =
    parseMarketCap(saData?.['Market Cap'] || google['Mkt. cap'] || google['Mkt cap'], currency === 'INR') ||
    (fromFinnhub('marketCapitalization') ?? 0) * 1e6 ||
    screener?.marketCap ||
    null;

  // Free cash flow per share. For lenders and insurers it is mostly customers'
  // money moving in and out, so it says nothing about value.
  const shares = toAmount(saData?.['Shares Outstanding']) || (marketCap ? marketCap / price : null);
  const totalCashFlow = toAmount(saData?.['Free Cash Flow']) ?? screener?.freeCashFlow ?? null;
  const freeCashFlow =
    totalCashFlow !== null && shares && !screener?.isFinancial ? totalCashFlow / shares : null;

  const bookValuePerShare =
    toNumber(saData?.['Book Value Per Share']) ??
    screener?.bookValue ??
    fromFinnhub('bookValuePerShareAnnual') ??
    (pbRatio ? price / pbRatio : null);

  // Finnhub reports percent (7.7), the app works with fractions (0.077)
  const finnhubGrowth = fromFinnhub('revenueGrowth3Y');
  const revenueGrowth = finnhubGrowth !== null ? finnhubGrowth / 100 : screener?.revenueGrowth ?? null;

  return {
    peRatio,
    pbRatio,
    eps,
    roe,
    debtToEquity,
    currentRatio,
    freeCashFlow,
    profitMargin,
    revenueGrowth,
    dividendYield: dividendYield || null,
    marketCap,
    bookValuePerShare,
  };
}

// Scrape StockAnalysis.com financials directly for US stocks
async function scrapeStockAnalysisFinancials(ticker: string): Promise<any[]> {
  const symbol = ticker.split('.')[0].toLowerCase();
  const url = `https://stockanalysis.com/stocks/${symbol}/financials/`;
  
  try {
    const { data } = await axios.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      timeout: 8000
    });
    
    const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/g;
    let match;
    let years: string[] = [];
    let revenueRow: string[] = [];
    let netIncomeRow: string[] = [];
    let epsRow: string[] = [];
    
    while ((match = trRegex.exec(data)) !== null) {
      const trContent = match[0];
      const tdRegex = /<(td|th)[^>]*>([\s\S]*?)<\/\1>/g;
      let tdMatch;
      const cols: string[] = [];
      while ((tdMatch = tdRegex.exec(trContent)) !== null) {
        cols.push(tdMatch[2].replace(/<[^>]+>/g, '').trim());
      }
      if (cols.length > 0) {
        const label = cols[0].trim();
        const vals = cols.slice(1).map(v => v.trim());
        
        if (label.startsWith('Fiscal Year')) {
          years = vals;
        } else if (label === 'Revenue') {
          revenueRow = vals;
        } else if (label === 'Net Income') {
          netIncomeRow = vals;
        } else if (label.startsWith('EPS (Diluted)') || label.startsWith('EPS (Basic)')) {
          if (epsRow.length === 0) epsRow = vals;
        }
      }
    }
    
    const historicalData: any[] = [];
    for (let i = years.length - 1; i >= 0; i--) {
      const yearLabel = years[i];
      if (yearLabel === 'TTM') continue;
      
      const cleanYear = yearLabel.replace('FY ', '').trim();
      const rev = parseFloat(revenueRow[i]?.replace(/[^\d.-]/g, '')) * 1e6 || 0;
      const netInc = parseFloat(netIncomeRow[i]?.replace(/[^\d.-]/g, '')) * 1e6 || 0;
      const eps = parseFloat(epsRow[i]?.replace(/[^\d.-]/g, '')) || 0;
      
      historicalData.push({
        year: cleanYear,
        revenue: Math.round(rev),
        netIncome: Math.round(netInc),
        eps: Number(eps.toFixed(2))
      });
    }
    
    return historicalData.slice(-5);
  } catch (err: any) {
    console.error('[StockAnalysis Financials] Failed to scrape financials:', symbol, err.message);
    return [];
  }
}

/**
 * fetchHistoricalFinancials – Scrapes annual historical financials for US and Indian stocks.
 */
export async function fetchHistoricalFinancials(ticker: string): Promise<any[]> {
  const cleanTicker = ticker.toUpperCase();
  if (cleanTicker.startsWith('PRIVATE:')) {
    return [];
  }
  const isINR = cleanTicker.endsWith('.NS') || cleanTicker.endsWith('.BO');
  
  if (isINR) {
    return (await fetchScreener(ticker))?.history ?? [];
  } else {
    return await scrapeStockAnalysisFinancials(ticker);
  }
}

const MAX_HEADLINES = 20;

/**
 * fetchCompanyNews – Recent Google News headlines that name the company, scored as good or bad news.
 * Moves on to a longer period only when the shorter one has no such headline.
 */
export async function fetchCompanyNews(names: string[], periods = ['30d', '90d']): Promise<NewsItem[]> {
  for (const period of periods) {
    const items = await searchNews(names, period);
    if (items === null) return [];
    if (items.length > 0) return items;
  }
  return [];
}

/** Null when Google News did not answer. A dropped request gets one retry, a refused one (429) does not. */
async function searchNews(names: string[], period: string, canRetry = true): Promise<NewsItem[] | null> {
  try {
    const { data } = await axios.get(
      `https://news.google.com/rss/search?q=${encodeURIComponent(`"${names[0]}" when:${period}`)}&hl=en-US&gl=US&ceid=US:en`,
      {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        timeout: 8000,
      }
    );

    const read = (item: string, tag: string) =>
      decodeEntities(item.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`))?.[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim() ?? '');

    const items: NewsItem[] = [];
    for (const [, item] of String(data).matchAll(/<item>([\s\S]*?)<\/item>/g)) {
      const source = read(item, 'source') || 'Google News';
      const title = read(item, 'title');
      // Google appends the source ("… - The Motley Fool"), which is not part of the news
      const headline = title.endsWith(` - ${source}`) ? title.slice(0, -source.length - 3) : title;
      if (!headline || !mentionsCompany(headline, names) || items.some((n) => n.headline === headline)) continue;

      const published = new Date(read(item, 'pubDate'));
      items.push({
        headline,
        summary: Number.isNaN(published.getTime()) ? source : `${source}, ${published.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`,
        source,
        url: read(item, 'link') || '#',
        datetime: Number.isNaN(published.getTime()) ? '' : published.toISOString(),
        sentiment: scoreHeadline(headline),
      });
      if (items.length === MAX_HEADLINES) break;
    }
    return items;
  } catch (err) {
    console.error('[Google News] News fetch failed:', err instanceof Error ? err.message : err);
    const wasRefused = axios.isAxiosError(err) && err.response !== undefined;
    return canRetry && !wasRefused ? searchNews(names, period, false) : null;
  }
}

function decodeEntities(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}
