// ============================================
// Alladin – LangGraph Agent State Definition
// ============================================
// This file defines the shared, strongly-typed state that flows through every
// node of the LangGraph investment-analysis workflow. Each node reads from
// and writes to a specific subset of these fields.
// ============================================

/**
 * Core financial metrics derived from income statement, balance sheet
 * and cash-flow statement.  Graham-style ratios take priority.
 */
export interface FinancialMetrics {
  peRatio: number | null;
  pbRatio: number | null;
  eps: number | null;
  roe: number | null;
  debtToEquity: number | null;
  currentRatio: number | null;
  freeCashFlow: number | null;
  profitMargin: number | null;
  revenueGrowth: number | null; // fraction: 0.08 = 8% (the other rates are in percent)
  dividendYield: number | null;
  marketCap: number | null;
  bookValuePerShare: number | null;
}

/**
 * Company profile – lightweight metadata that the Data Fetcher resolves
 * from the user-supplied query string.
 */
export interface CompanyProfile {
  name: string;
  ticker: string;
  exchange: string;
  industry: string;
  sector: string;
  country: string;
  currency: string;
  currentPrice: number;
  high52Week: number;
  low52Week: number;
  logo: string;
  weburl: string;
  marketCap: number;
}

/**
 * A single news item used by both the Sentiment and Geopolitics analysts.
 */
export interface NewsItem {
  headline: string;
  summary: string;
  source: string;
  url: string;
  datetime: string;
  sentiment: number; // –1 to +1
}

/**
 * Output of the Fundamental Analyst node.
 */
export interface FundamentalAnalysis {
  metrics: FinancialMetrics;
  grahamChecklist: {
    criterion: string;
    passed: boolean;
    value: string;
    threshold: string;
  }[];
  highlights: string[];
  historicalData: {
    year: string;
    revenue: number;
    netIncome: number;
    eps: number;
  }[];
  score: number; // 0 – 100
  analysis: string; // LLM-generated markdown
}

/**
 * Output of the Sentiment Analyst node (Mr. Market).
 */
export interface SentimentAnalysis {
  overallSentiment: 'extreme_fear' | 'fear' | 'neutral' | 'greed' | 'extreme_greed';
  sentimentScore: number; // 0 – 100  (0 = extreme fear)
  newsItems: NewsItem[];
  /** How many recent headlines read as good, bad or neither. */
  headlines: { positive: number; negative: number; neutral: number };
  analysis: string;
}

/**
 * Output of the Geopolitics & Macro Analyst node.
 */
export interface GeopoliticsAnalysis {
  risks: {
    factor: string;
    severity: 'low' | 'medium' | 'high' | 'critical';
    likelihood: 'low' | 'medium' | 'high';
    description: string;
  }[];
  opportunities: string[];
  macroIndicators: { name: string; value: string; impact: string }[];
  analysis: string;
}

/**
 * Output of the Valuation Expert node.
 */
export interface ValuationAnalysis {
  grahamValue: number | null;
  dcfValue: number | null;
  intrinsicValue: number | null;
  currentPrice: number;
  marginOfSafety: number | null; // percentage
  scenarios: {
    bull: { price: number; reasoning: string };
    base: { price: number; reasoning: string };
    bear: { price: number; reasoning: string };
  };
  analysis: string;
}

/**
 * Final output of the Decision Maker node.
 */
export interface InvestmentDecision {
  action: 'INVEST' | 'PASS' | 'WAIT_MONITOR';
  confidenceScore: number; // 0 – 100
  targetPrice: number | null;
  stopLoss: number | null;
  timeHorizon: string;
  reasoning: string; // Full markdown report
  sources: { title: string; url: string; confidence: number }[];
  disclaimer: string;
}

// ============================================
// Private Companies
// ============================================

export interface PrivateCompanyFact {
  label: string;
  value: string;
  source: string;
  url: string;
}

/** What was found about an unlisted company. It has no valuation and no verdict. */
export interface PrivateCompanyReport {
  overview: { text: string; source: string; url: string } | null;
  facts: PrivateCompanyFact[];
  excerpts: { text: string; title: string; url: string }[];
  newsItems: NewsItem[];
  /** True when too little was found to describe the company. */
  isLimited: boolean;
  /** True when web search did not answer, so more may exist than is shown. */
  searchFailed: boolean;
  /** Why there is no verdict. */
  note: string;
  markdown: string;
}

// ============================================
// Company Resolution
// ============================================

/** How the caller wants the query looked up. */
export interface CompanyLookup {
  /** Analyze exactly this symbol (the user picked a suggestion). */
  ticker?: string;
  /** Use the text as typed, without spelling correction. */
  exact?: boolean;
}

export interface CompanySuggestion {
  name: string;
  ticker: string;
  exchange: string;
}

/** What the user's text turned out to mean. */
export interface CompanyResolution {
  /**
   * matched     – a listed company was found
   * unlisted    – no listing, treat as a private company
   * ambiguous   – several near misses, the user has to choose
   * unavailable – the search providers could not be reached
   */
  status: 'matched' | 'unlisted' | 'ambiguous' | 'unavailable';
  typed: string;
  name: string;
  ticker: string | null;
  /** True when the spelling was corrected. */
  corrected: boolean;
  suggestions: CompanySuggestion[];
}

// ============================================
// Aggregate Agent State
// ============================================

/**
 * The master state object carried across every LangGraph node.
 * Each node writes to its own key; the Decision Maker reads all.
 */
export interface AgentState {
  // -- Input --
  query: string;
  lookup: CompanyLookup;

  // -- Data Fetcher output --
  resolution: CompanyResolution | null;
  company: CompanyProfile | null;
  rawFinancials: Record<string, unknown> | null;
  newsItems: NewsItem[];

  // -- Analyst outputs (written in parallel) --
  fundamentals: FundamentalAnalysis | null;
  sentiment: SentimentAnalysis | null;
  geopolitics: GeopoliticsAnalysis | null;
  valuation: ValuationAnalysis | null;

  // -- Final output: a decision for listed companies, a report for private ones --
  decision: InvestmentDecision | null;
  privateReport: PrivateCompanyReport | null;

  // -- Meta --
  scrapedUrls?: { title: string; url: string; confidence: number }[];
  errors: string[];
  status: 'idle' | 'fetching' | 'analyzing' | 'deciding' | 'complete' | 'error';
}

/**
 * Factory that produces a fresh initial state for every new analysis run.
 */
export function createInitialState(query: string, lookup: CompanyLookup = {}): AgentState {
  return {
    query,
    lookup,
    resolution: null,
    company: null,
    rawFinancials: null,
    newsItems: [],
    fundamentals: null,
    sentiment: null,
    geopolitics: null,
    valuation: null,
    decision: null,
    privateReport: null,
    scrapedUrls: [],
    errors: [],
    status: 'idle',
  };
}
