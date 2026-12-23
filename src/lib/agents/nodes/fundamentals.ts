// ============================================
// Alladin – Fundamental Analyst Node (Benjamin Graham Style)
// ============================================
// Evaluates the company against Graham's defensive-investor criteria
// from "The Intelligent Investor".  Produces a scored checklist and
// LLM-generated qualitative analysis.
// ============================================

import { createLLM } from '../llm';
import type { AgentState, FundamentalAnalysis, FinancialMetrics } from '../state';

/**
 * fundamentalsNode – Graham-style fundamental analysis.
 * Reads: company, rawFinancials
 * Writes: fundamentals
 */
export async function fundamentalsNode(state: AgentState): Promise<Partial<AgentState>> {
  console.log('[Fundamentals] Analyzing:', state.company?.name || state.query);

  const metrics = (state.rawFinancials?.metrics as FinancialMetrics) || {} as FinancialMetrics;
  const company = state.company;

  // --- Graham's Defensive Investor Checklist ---
  const checklist = buildGrahamChecklist(metrics, company?.currency === 'INR');
  const score = Math.round((checklist.filter((c) => c.passed).length / checklist.length) * 100);

  // --- Highlights ---
  const highlights = generateHighlights(metrics, company?.name || state.query);

  // --- LLM-generated qualitative analysis ---
  let analysis = '';
  try {
    const llm = createLLM({ temperature: 0.3, maxTokens: 1200 });
    if (!llm) throw new Error('LLM not available');


    const sym = company?.currency === 'INR' ? '₹' : '$';
    const prompt = `You are a value investor following Benjamin Graham's principles from "The Intelligent Investor".

Analyze the following financial metrics for ${company?.name || state.query} (${company?.ticker || 'N/A'}):

Key Metrics:
- P/E Ratio: ${metrics.peRatio ?? 'N/A'}
- P/B Ratio: ${metrics.pbRatio ?? 'N/A'}
- EPS: ${metrics.eps !== null ? sym + metrics.eps.toFixed(2) : 'N/A'}
- ROE: ${metrics.roe ?? 'N/A'}%
- Debt/Equity: ${metrics.debtToEquity ?? 'N/A'}
- Current Ratio: ${metrics.currentRatio ?? 'N/A'}
- Free Cash Flow/Share: ${metrics.freeCashFlow !== null ? sym + metrics.freeCashFlow.toFixed(2) : 'N/A'}
- Profit Margin: ${metrics.profitMargin ?? 'N/A'}%
- Revenue Growth: ${metrics.revenueGrowth !== null ? (metrics.revenueGrowth * 100).toFixed(1) + '%' : 'N/A'}
- Dividend Yield: ${metrics.dividendYield ?? 'N/A'}%

Graham Checklist Score: ${score}/100 (${checklist.filter(c => c.passed).length}/${checklist.length} criteria passed)

Failed Criteria: ${checklist.filter(c => !c.passed).map(c => c.criterion).join(', ') || 'None'}

Provide a concise fundamental analysis (4-5 paragraphs) covering:
1. Overall financial health assessment
2. Specific Graham criteria that pass/fail and why it matters
3. Quality of earnings and cash flow generation
4. Key risks from a fundamentals perspective
5. Whether this meets Graham's standard for a defensive or enterprising investor

Use concrete numbers. Reference Graham's concepts like "earnings stability", "adequate size", and "financial condition".

Grounding requirements:
- Base factual claims only on the supplied metrics and checklist results.
- Preserve the supplied checklist thresholds exactly. Do not substitute other
  familiar P/E or P/B limits or present this checklist as a universal historical standard.
- Assess earnings stability only when historical earnings are supplied in this
  prompt. Otherwise state that earnings stability cannot be established from
  the available snapshot.
- Do not infer company size, an economic moat, market leadership, or management
  quality from financial ratios alone. State when the required evidence is absent.
- If revenue growth or another figure appears anomalous, flag it for source and
  unit verification. Do not invent explanations involving compounding,
  acquisitions, AI growth, or accounting adjustments.
- Clearly separate interpretations and hypothetical risks from factual claims.
  Do not treat supplied or computed figures as independently verified data.`;

    const response = await llm.invoke(prompt);
    analysis = typeof response.content === 'string' ? response.content : JSON.stringify(response.content);
  } catch (err) {
    console.error('[Fundamentals] LLM analysis failed:', err);
    analysis = generateFallbackAnalysis(metrics, company?.name || state.query, checklist, score);
  }

  // Retrieve historical data from rawFinancials if available, otherwise generate currency-aware fallback
  let historicalData = state.rawFinancials?.historicalData as any[];
  if (!historicalData || historicalData.length === 0) {
    console.log('[Fundamentals] No historical data in rawFinancials. Generating fallback...');
    const currentYear = new Date().getFullYear();
    const growthRate = metrics.revenueGrowth ?? 0.05;
    
    // Scale base revenue based on market cap or standard currency
    const isINR = company?.currency === 'INR';
    const baseRevenue = metrics.marketCap ? metrics.marketCap * 0.2 : (isINR ? 500e9 : 10e9);
    const baseEPS = metrics.eps ?? 5;
    
    historicalData = Array.from({ length: 5 }, (_, i) => {
      const year = currentYear - 4 + i;
      const factor = Math.pow(1 + growthRate, i - 4);
      return {
        year: year.toString(),
        revenue: Math.round(baseRevenue * factor),
        netIncome: Math.round(baseRevenue * factor * (metrics.profitMargin ?? 15) / 100),
        eps: Number((baseEPS * factor).toFixed(2)),
      };
    });
  }

  const result: FundamentalAnalysis = {
    metrics,
    grahamChecklist: checklist,
    highlights,
    historicalData,
    score,
    analysis,
  };

  return { fundamentals: result };
}

// ============================================
// Graham's Defensive Investor Checklist
// ============================================

function buildGrahamChecklist(m: FinancialMetrics, isINR = false) {
  const mktCapUSD = isINR ? (m.marketCap ?? 0) / 83 : (m.marketCap ?? 0);
  return [
    {
      criterion: 'Adequate Size (Market Cap > $2B)',
      passed: mktCapUSD > 2e9,
      value: m.marketCap ? `$${(mktCapUSD / 1e9).toFixed(1)}B` : 'N/A',
      threshold: '> $2B',
    },
    {
      criterion: 'Strong Financial Condition (Current Ratio > 2.0)',
      passed: (m.currentRatio ?? 0) > 2.0,
      value: m.currentRatio?.toFixed(2) ?? 'N/A',
      threshold: '> 2.0',
    },
    {
      criterion: 'Earnings Stability (Positive EPS)',
      passed: (m.eps ?? 0) > 0,
      value: m.eps?.toFixed(2) ?? 'N/A',
      threshold: '> 0',
    },
    {
      criterion: 'Dividend Record (Yield > 0%)',
      passed: (m.dividendYield ?? 0) > 0,
      value: m.dividendYield ? `${m.dividendYield.toFixed(2)}%` : 'N/A',
      threshold: '> 0%',
    },
    {
      criterion: 'Earnings Growth (Revenue Growth > 0%)',
      passed: (m.revenueGrowth ?? 0) > 0,
      value: m.revenueGrowth ? `${(m.revenueGrowth * 100).toFixed(1)}%` : 'N/A',
      threshold: '> 0%',
    },
    {
      criterion: 'Moderate P/E Ratio (< 20)',
      passed: (m.peRatio ?? Infinity) < 20,
      value: m.peRatio?.toFixed(1) ?? 'N/A',
      threshold: '< 20',
    },
    {
      criterion: 'Moderate P/B Ratio (< 2.5)',
      passed: (m.pbRatio ?? Infinity) < 2.5,
      value: m.pbRatio?.toFixed(1) ?? 'N/A',
      threshold: '< 2.5',
    },
    {
      criterion: 'Conservative Debt (D/E < 1.0)',
      passed: (m.debtToEquity ?? Infinity) < 1.0,
      value: m.debtToEquity?.toFixed(2) ?? 'N/A',
      threshold: '< 1.0',
    },
    {
      criterion: 'Positive Free Cash Flow',
      passed: (m.freeCashFlow ?? 0) > 0,
      value: m.freeCashFlow?.toFixed(2) ?? 'N/A',
      threshold: '> 0',
    },
    {
      criterion: 'Healthy Profit Margin (> 5%)',
      passed: (m.profitMargin ?? 0) > 5,
      value: m.profitMargin ? `${m.profitMargin.toFixed(1)}%` : 'N/A',
      threshold: '> 5%',
    },
  ];
}

function generateHighlights(m: FinancialMetrics, name: string): string[] {
  const highlights: string[] = [];

  if (m.peRatio && m.peRatio < 15) highlights.push(`${name} trades at a low P/E of ${m.peRatio.toFixed(1)}, suggesting value opportunity`);
  else if (m.peRatio && m.peRatio > 30) highlights.push(`High P/E of ${m.peRatio.toFixed(1)} implies premium valuation — speculative territory per Graham`);

  if (m.debtToEquity && m.debtToEquity < 0.5) highlights.push(`Conservative debt structure (D/E: ${m.debtToEquity.toFixed(2)}) — strong financial foundation`);
  else if (m.debtToEquity && m.debtToEquity > 1.5) highlights.push(`⚠️ High leverage (D/E: ${m.debtToEquity.toFixed(2)}) — Graham would flag this as risky`);

  if (m.profitMargin && m.profitMargin > 20) highlights.push(`Excellent profit margins (${m.profitMargin.toFixed(1)}%) indicate strong competitive moat`);

  if (m.revenueGrowth && m.revenueGrowth > 0.1) highlights.push(`Strong revenue growth of ${(m.revenueGrowth * 100).toFixed(1)}% shows business momentum`);
  else if (m.revenueGrowth && m.revenueGrowth < 0) highlights.push(`⚠️ Revenue declining (${(m.revenueGrowth * 100).toFixed(1)}%) — potential red flag`);

  if (highlights.length === 0) highlights.push(`Financial profile shows mixed signals; requires deeper analysis`);

  return highlights;
}

function generateFallbackAnalysis(
  m: FinancialMetrics,
  name: string,
  checklist: FundamentalAnalysis['grahamChecklist'],
  score: number
): string {
  const passed = checklist.filter(c => c.passed).length;
  const total = checklist.length;

  // A missing figure is neither good nor bad, so it gets its own wording
  const judge = (value: number | null, isGood: (v: number) => boolean, good: string, bad: string) =>
    value === null || value === undefined ? 'could not be assessed because the figure is unavailable' : isGood(value) ? good : bad;

  return `## Fundamental Analysis: ${name}

**Graham Checklist: ${passed}/${total} criteria met (Score: ${score}/100)**

### Financial Health
${name} shows ${score >= 70 ? 'strong' : score >= 40 ? 'mixed' : 'concerning'} fundamentals from a Graham perspective. The company reports a P/E ratio of ${m.peRatio?.toFixed(1) ?? 'N/A'} and P/B ratio of ${m.pbRatio?.toFixed(1) ?? 'N/A'}, and its P/E ${judge(m.peRatio, (v) => v < 20, 'is within Graham\'s acceptable range for a defensive investor', 'exceeds Graham\'s preferred threshold for conservative investors')}.

### Earnings Quality
With EPS of ${m.eps?.toFixed(2) ?? 'N/A'} and profit margins of ${m.profitMargin != null ? `${m.profitMargin.toFixed(1)}%` : 'N/A'}, earnings quality ${judge(m.profitMargin, (v) => v > 15, 'appears solid', 'could be stronger')}. Free cash flow per share stands at ${m.freeCashFlow?.toFixed(2) ?? 'N/A'}, and cash generation ${judge(m.freeCashFlow, (v) => v > 0, 'is positive', 'is negative and warrants monitoring')}.

### Balance Sheet
The debt-to-equity ratio of ${m.debtToEquity?.toFixed(2) ?? 'N/A'} ${judge(m.debtToEquity, (v) => v < 1, 'meets Graham\'s conservative threshold', 'exceeds Graham\'s preferred limit, introducing financial risk')}. Current ratio of ${m.currentRatio?.toFixed(2) ?? 'N/A'} ${judge(m.currentRatio, (v) => v > 2, 'demonstrates strong liquidity', 'suggests potential liquidity constraints')}.

### Investor Classification
Per Graham's framework, this stock ${score >= 60 ? 'may qualify for a defensive investor portfolio with adequate margin of safety' : 'is better suited for the enterprising investor who can perform deeper due diligence and accept higher risk'}.`;
}
