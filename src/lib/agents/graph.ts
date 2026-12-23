// ============================================
// Alladin – LangGraph DAG Composition
// ============================================
// Orchestrates the full investment-analysis pipeline as a stateful
// Directed Acyclic Graph:
//
//   START → Fetcher → [Fundamentals | Sentiment | Geopolitics | Valuation] → Decision → END
//                └──→ private company: report of what was found → END
//
// The four analyst nodes only depend on the fetcher, so they run at the
// same time (Promise.all).  The decision node waits for all of them and
// makes the final call from their combined output.
// ============================================

import type { AgentState, CompanyLookup } from './state';
import { createInitialState } from './state';
import { dataFetcherNode } from './nodes/fetcher';
import { fundamentalsNode } from './nodes/fundamentals';
import { sentimentNode } from './nodes/sentiment';
import { geopoliticsNode } from './nodes/geopolitics';
import { valuationNode } from './nodes/valuation';
import { decisionNode } from './nodes/decision';

/**
 * Run the full Alladin investment analysis pipeline.
 *
 * This is the primary entry-point called by the /api/analyze route:
 * fetcher → four analysts in parallel → decision.
 */
export async function runInvestmentAnalysis(
  query: string,
  lookup: CompanyLookup = {},
  onProgress?: (status: string, detail?: string) => void
): Promise<AgentState> {
  console.log('\n============================');
  console.log(`[Alladin] Starting analysis for: "${query}"`);
  console.log('============================\n');

  let state: AgentState = createInitialState(query, lookup);

  // ── Step 1: Data Fetching ──────────────────────────────────────
  onProgress?.('fetching', 'Resolving ticker & fetching financial data...');
  try {
    const fetchResult = await dataFetcherNode(state);
    state = { ...state, ...fetchResult };
  } catch (err) {
    console.error('[Graph] Fetcher node failed:', err);
    state.errors.push(`Data fetching failed: ${err}`);
    state.status = 'error';
    return state;
  }

  // Bail out early if we couldn't even resolve the ticker
  if (state.status === 'error') {
    console.error('[Graph] Aborting — fetcher returned error state');
    return state;
  }

  // Private companies get a report of what was found instead of the stock analysis
  if (state.privateReport) {
    console.log(`[Alladin] ✅ Private company report ready: ${state.company?.name}`);
    return state;
  }

  console.log(`[Graph] Data fetched for ${state.company?.name} (${state.company?.ticker})`);

  // ── Step 2: Parallel Analyst Fan-out ───────────────────────────
  onProgress?.('analyzing', 'Running fundamental, sentiment, geopolitics & valuation analysis...');

  // safeRun never rejects, so one failing analyst cannot cancel the others.
  const fetched = state;
  const analystResults = await Promise.all([
    safeRun('Fundamentals', () => fundamentalsNode(fetched)),
    safeRun('Sentiment', () => sentimentNode(fetched)),
    safeRun('Geopolitics', () => geopoliticsNode(fetched)),
    safeRun('Valuation', () => valuationNode(fetched)),
  ]);

  // Each analyst writes its own key; the lists they share are concatenated.
  state = {
    ...Object.assign({}, fetched, ...analystResults),
    scrapedUrls: [...(fetched.scrapedUrls ?? []), ...analystResults.flatMap((r) => r.scrapedUrls ?? [])],
    errors: [...fetched.errors, ...analystResults.flatMap((r) => r.errors ?? [])],
  };

  console.log('[Graph] All analysts complete. Generating final decision...');

  // ── Step 3: Decision Synthesis ─────────────────────────────────
  onProgress?.('deciding', 'Synthesizing final investment decision...');

  try {
    const decisionResult = await decisionNode(state);
    state = { ...state, ...decisionResult };
  } catch (err) {
    console.error('[Graph] Decision node failed:', err);
    state.errors.push(`Decision generation failed: ${err}`);
    state.status = 'error';
  }

  console.log(`\n[Alladin] ✅ Analysis complete: ${state.decision?.action || 'ERROR'}`);
  console.log(`  Confidence: ${state.decision?.confidenceScore || 0}%`);
  console.log(`  Margin of Safety: ${state.valuation?.marginOfSafety?.toFixed(1) || 'N/A'}%`);
  console.log('============================\n');

  return state;
}

/**
 * Safe wrapper – ensures one analyst failure doesn't crash the pipeline.
 */
async function safeRun(
  name: string,
  fn: () => Promise<Partial<AgentState>>
): Promise<Partial<AgentState>> {
  const startedAt = Date.now();
  try {
    const result = await fn();
    console.log(`[Graph] ${name} finished in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
    return result;
  } catch (err) {
    console.error(`[Graph] ${name} node failed:`, err);
    return { errors: [`${name} analysis failed: ${err}`] };
  }
}
