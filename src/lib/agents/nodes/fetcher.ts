// ============================================
// Alladin – Data Fetcher Node
// ============================================
// First node in the LangGraph DAG. Resolves the user's query to a
// stock ticker, fetches the company profile, financial metrics, and
// recent news.  All downstream analyst nodes depend on this output.
// ============================================

import type { AgentState, CompanyProfile } from '../state';
import { fetchCompanyProfile, fetchFinancialMetrics, fetchCompanyNews, fetchHistoricalFinancials, fetchStockAnalysis, mapTickerToGoogleFinance, stockAnalysisUrl } from '../../api/finnhub';
import { resolveCompany } from '../../api/resolver';
import { fetchScreener } from '../../api/screener';
import { KNOWN_COMPANIES } from '../../api/companies';
import { isLLMAvailable } from '../llm';
import { privateCompanyNode } from './private-company';

/**
 * dataFetcherNode – Resolves ticker, fetches profile + metrics + news.
 * Writes to: resolution, company, rawFinancials, newsItems, status, errors, scrapedUrls
 */
export async function dataFetcherNode(state: AgentState): Promise<Partial<AgentState>> {
  console.log('[Fetcher] Starting data fetch for:', state.query);
  console.log('[Fetcher] Env Debug:', {
    hasKey: !!process.env.OPENAI_API_KEY,
    keyLength: process.env.OPENAI_API_KEY?.length || 0,
    keyPrefix: process.env.OPENAI_API_KEY ? process.env.OPENAI_API_KEY.substring(0, 8) : 'none',
    baseUrl: process.env.OPENAI_BASE_URL || 'none',
    model: process.env.LLM_MODEL || 'none',
    mockMode: process.env.MOCK_MODE || 'none',
  });

  // Check LLM availability — log a warning but do NOT abort.
  // The pipeline can still produce useful results with fallback analysis.
  if (!isLLMAvailable()) {
    console.warn('[Fetcher] LLM is not available. The pipeline will use fallback analysis for all nodes.');
  }

  const errors: string[] = [];
  const scrapedUrls: { title: string; url: string; confidence: number }[] = [];

  // --- Step 1: Resolve what the user typed to a company ---
  const resolution = await resolveCompany(state.query, state.lookup);
  console.log(`[Fetcher] "${state.query}" → ${resolution.status}: ${resolution.name} (${resolution.ticker ?? 'no ticker'})`);

  if (resolution.status === 'ambiguous' || resolution.status === 'unavailable') {
    const message = resolution.status === 'ambiguous'
      ? `We couldn't find an exact match for "${state.query}".`
      : 'Company search is temporarily unavailable. Please try again in a moment.';
    return { resolution, errors: [...state.errors, message], status: 'error' };
  }

  const companyName = resolution.name;
  if (resolution.ticker === null) {
    return { resolution, ...(await privateCompanyNode(state, companyName)) };
  }

  const ticker = resolution.ticker;

  // --- Step 2: Fetch company profile ---
  let company: CompanyProfile | null = await fetchCompanyProfile(ticker);
  if (!company) {
    errors.push('Company profile unavailable; proceeding with limited data.');
    const cleanTicker = ticker.toUpperCase().replace('.NS', '');
    company = {
      name: cleanTicker,
      ticker: ticker.toUpperCase(),
      exchange: ticker.toUpperCase().endsWith('.NS') ? 'NSE' : 'NASDAQ',
      industry: 'Diversified Industries',
      sector: 'Diversified Industries',
      country: ticker.toUpperCase().endsWith('.NS') ? 'India' : 'US',
      currency: ticker.toUpperCase().endsWith('.NS') ? 'INR' : 'USD',
      currentPrice: ticker.toUpperCase().endsWith('.NS') ? 500 : 100,
      high52Week: ticker.toUpperCase().endsWith('.NS') ? 600 : 120,
      low52Week: ticker.toUpperCase().endsWith('.NS') ? 400 : 80,
      logo: '',
      weburl: '',
      marketCap: ticker.toUpperCase().endsWith('.NS') ? 1e11 : 1e10,
    };
  }

  // Collect public company scraped URLs
  const googleTicker = mapTickerToGoogleFinance(ticker);
  scrapedUrls.push({
    title: `${company?.name || ticker} Google Finance Page`,
    url: `https://www.google.com/finance/quote/${googleTicker}`,
    confidence: 0.90
  });

  const isINR = ticker.toUpperCase().endsWith('.NS') || ticker.toUpperCase().endsWith('.BO');
  const cleanTicker = ticker.split('.')[0].toUpperCase();
  if (isINR) {
    // Already loaded for the profile, so these come from the page cache
    const [screener, statistics] = await Promise.all([fetchScreener(ticker), fetchStockAnalysis(ticker)]);
    if (screener) {
      scrapedUrls.push({
        title: `${company?.name || cleanTicker} Screener.in Profile`,
        url: screener.url,
        confidence: 0.90
      });
    }
    if (statistics) {
      scrapedUrls.push({
        title: `${company?.name || cleanTicker} StockAnalysis.com Statistics`,
        url: stockAnalysisUrl(ticker),
        confidence: 0.90
      });
    }
  } else {
    const saSymbol = cleanTicker.toLowerCase();
    scrapedUrls.push({
      title: `${company?.name || cleanTicker} StockAnalysis.com Statistics`,
      url: `https://stockanalysis.com/stocks/${saSymbol}/statistics/`,
      confidence: 0.90
    });
    scrapedUrls.push({
      title: `${company?.name || cleanTicker} StockAnalysis.com Financials`,
      url: `https://stockanalysis.com/stocks/${saSymbol}/financials/`,
      confidence: 0.90
    });
  }

  if (company?.weburl) {
    scrapedUrls.push({
      title: `${company.name} Official Website`,
      url: company.weburl,
      confidence: 0.95
    });
  }

  // --- Step 3: Fetch metrics, history and news (independent, so in parallel) ---
  const [metrics, historicalData, newsItems] = await Promise.all([
    fetchFinancialMetrics(ticker),
    fetchHistoricalFinancials(ticker),
    fetchCompanyNews(newsNames(company, companyName)),
  ]);
  for (const item of newsItems) {
    if (item.url && item.url !== '#') {
      scrapedUrls.push({
        title: item.headline,
        url: item.url,
        confidence: 0.70
      });
    }
  }

  console.log(
    `[Fetcher] Fetched: profile=${!!company}, metrics=${!!metrics}, historicalData=${historicalData.length} years, news=${newsItems.length} items`
  );

  return {
    resolution,
    company: company || null,
    rawFinancials: { metrics, historicalData } as Record<string, unknown>,
    newsItems,
    scrapedUrls,
    errors: [...state.errors, ...errors],
    status: 'analyzing',
  };
}

/** Trailing words that headlines leave out: "Reliance Industries" is just "Reliance". */
const DESCRIPTOR = /\s+(?:industries|motor|platforms|technologies|systems|international|enterprises|chase|incorporated|inc\.?|corporation|corp\.?|company|co\.?|limited|ltd\.?|plc|&)$/i;

/** The names a company goes by in headlines. The first one is used for searching. */
function newsNames({ ticker, name }: CompanyProfile, resolvedName: string): string[] {
  // The resolved name is the bare symbol when the user picked a ticker
  const names = [name, ...(resolvedName.toUpperCase() === ticker ? [] : [resolvedName])]
    .map((n) => n.replace(/[,.]?\s+(?:inc|corp|corporation|company|co|limited|ltd|plc)\.?$/i, ''));
  const known = KNOWN_COMPANIES.find((c) => c.ticker === ticker);
  const short = names.map((name) => {
    let result = name;
    while (DESCRIPTOR.test(result)) result = result.replace(DESCRIPTOR, '');
    return result;
  });
  const symbol = ticker.replace(/\.(NS|BO)$/i, '');
  const all = [...names, ...(known ? [known.name, ...(known.aliases ?? [])] : []), ...short, ...(symbol.length > 2 ? [symbol] : [])];
  return [...new Set(all.filter(Boolean))];
}
