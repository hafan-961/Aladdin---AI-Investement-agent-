// ============================================
// Alladin – Sentiment Analyst Node (Mr. Market)
// ============================================
// Channels Benjamin Graham's "Mr. Market" allegory: the market is an
// emotional partner who alternates between euphoria and panic.
// This node scores the emotional temperature and identifies whether
// the crowd is creating a buying opportunity or a bubble risk.
// ============================================

import { createLLM } from '../llm';
import type { AgentState, NewsItem, SentimentAnalysis } from '../state';
import { searchWeb } from '../../api/search';
import { summarizeHeadlines, type HeadlineSummary } from '../../headline-sentiment';

/**
 * sentimentNode – Mr. Market emotional analysis.
 * Reads: company, newsItems
 * Writes: sentiment
 */
export async function sentimentNode(state: AgentState): Promise<Partial<AgentState>> {
  console.log('[Sentiment] Analyzing market mood for:', state.company?.name || state.query);

  const company = state.company;
  const name = company?.name || state.query;
  const ticker = company?.ticker || state.query;

  // --- Gather additional sentiment data via search ---
  let searchResults: { title: string; content: string; url: string }[] = [];
  try {
    searchResults = await searchWeb(`${name} ${ticker} stock market sentiment Reddit Twitter investor opinion ${new Date().getFullYear()}`);
  } catch (err) {
    console.error('[Sentiment] Search failed:', err);
  }

  const scrapedUrls: { title: string; url: string; confidence: number }[] = [];
  for (const r of searchResults) {
    if (r.url && r.url !== '#') {
      scrapedUrls.push({
        title: r.title || `${name} Sentiment Source`,
        url: r.url,
        confidence: 0.75
      });
    }
  }

  // --- Score the mood from recent headlines ---
  const { score: sentimentScore, ...headlines } = summarizeHeadlines(state.newsItems);
  const headlineCount = state.newsItems.length;

  const overallSentiment = classifySentiment(sentimentScore);

  // --- LLM qualitative analysis ---
  let analysis = '';
  try {
    const llm = createLLM({ temperature: 0.4, maxTokens: 1000 });
    if (!llm) throw new Error('LLM not available');


    const newsContext = state.newsItems.slice(0, 12).map(
      (n) => `- ${n.headline} (${n.source}, sentiment: ${n.sentiment > 0 ? 'positive' : n.sentiment < 0 ? 'negative' : 'neutral'})`
    ).join('\n');

    const searchContext = searchResults
      .filter((s) => s.content.trim().length > 0)
      .slice(0, 5)
      .map((s, index) => {
        const passage = s.content
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(
            (line) =>
              line.length > 0 &&
              !/^(watch live|watch now|join pro|livestream|thumbnail|menu|unlock value)$/i.test(line)
          )
          .join(" ")
          .replace(/\s+/g, " ")
          .slice(0, 1200);

        return [
          `[S${index + 1}] ${s.title}`,
          `URL: ${s.url}`,
          `Evidence: ${passage}`,
        ].join("\n");
      })
      .join("\n\n");

    const prompt = `You are analyzing market sentiment through the lens of Benjamin Graham's "Mr. Market" allegory.

Company: ${name} (${ticker})
Supplied price (${company?.currency || 'unknown currency'}): ${company && Number.isFinite(company.currentPrice) && company.currentPrice > 0 ? company.currentPrice : 'Unavailable'}
Headline Sentiment Score: ${sentimentScore}/100 (${overallSentiment}), from ${headlineCount} recent headlines: ${headlines.positive} positive, ${headlines.negative} negative, ${headlines.neutral} neutral. 50 means balanced or no news.

Recent News:
${newsContext || 'No recent news available'}

Web Search Insights:
${searchContext || 'Limited data available'}

Provide a Mr. Market analysis (3-4 paragraphs):
1. What is Mr. Market's current mood? Is he euphoric, fearful, or somewhere in between?
2. Is the crowd creating a buying opportunity (excessive pessimism) or bubble risk (over-optimism)?
3. What would Graham advise: take advantage of Mr. Market's mood or wait?
4. Key behavioral biases visible in current market sentiment.

Frame everything through Graham's principle: "The investor's chief problem — and his worst enemy — is likely to be himself."

Use only supplied evidence for factual claims.
Do not infer a current price from a daily trading range.
If the supplied price is unavailable, omit current-price claims.
Do not assert cloud growth, market leadership, or other business
performance without supporting evidence.
Cite source IDs such as [S1] for search-based claims.
Clearly distinguish opinions and hypothetical scenarios from facts.
Preserve dates and measurement periods from source statistics. Do not present
historical hedge-fund holdings as current institutional backing.
Keep each source's sentiment scale, platform, and observation period distinct;
do not combine source mention counts with unrelated sentiment scores.
The score counts positive and negative words in headlines. Treat it as a rough
signal, not as a measurement of investor activity.
Mention volume alone does not establish herding, confirmation bias, investor
motives, or speculative behavior. Describe these only as possible interpretations
and explain the evidence limitations.
News headlines support only what they state, including qualifiers such as
"may" or "could"; do not turn them into confirmed business-performance claims.
Do not describe the supplied price as cheap, expensive, or offering a margin
of safety without supplied valuation evidence.`;

    const response = await llm.invoke(prompt);
    analysis = typeof response.content === 'string' ? response.content : JSON.stringify(response.content);
  } catch (err) {
    console.error('[Sentiment] LLM analysis failed:', err);
    analysis = generateFallbackSentiment(name, sentimentScore, overallSentiment, headlines, state.newsItems);
  }

  const result: SentimentAnalysis = {
    overallSentiment,
    sentimentScore,
    newsItems: state.newsItems,
    headlines,
    analysis,
  };

  return { sentiment: result, scrapedUrls };
}

function classifySentiment(score: number): SentimentAnalysis['overallSentiment'] {
  if (score <= 20) return 'extreme_fear';
  if (score <= 40) return 'fear';
  if (score <= 60) return 'neutral';
  if (score <= 80) return 'greed';
  return 'extreme_greed';
}

function generateFallbackSentiment(
  name: string,
  score: number,
  mood: string,
  counts: Omit<HeadlineSummary, 'score'>,
  news: NewsItem[]
): string {
  if (news.length === 0) {
    return `## Mr. Market Analysis: ${name}

No recent headlines about ${name} were found, so its mood cannot be judged. The score of ${score}/100 only means "no signal".`;
  }

  const examples = (isMatch: (n: NewsItem) => boolean) =>
    news.filter(isMatch).slice(0, 3).map((n) => `- ${n.headline} (${n.source})`).join('\n');
  const good = examples((n) => n.sentiment > 0);
  const bad = examples((n) => n.sentiment < 0);

  return `## Mr. Market Analysis: ${name}

**Sentiment Score: ${score}/100 — ${mood.replace('_', ' ').toUpperCase()}**

Based on ${news.length} recent headlines: ${counts.positive} positive, ${counts.negative} negative and ${counts.neutral} neutral.
${good ? `\n**Good news**\n${good}\n` : ''}${bad ? `\n**Bad news**\n${bad}\n` : ''}
### Current Market Mood
Mr. Market is currently displaying ${
    score > 70 ? 'significant optimism, bordering on euphoria' :
    score > 50 ? 'cautious optimism with underlying confidence' :
    score > 30 ? 'mixed emotions with a lean toward caution' :
    'notable pessimism, potentially driven by fear'
  }. As Graham would remind us, Mr. Market's daily price offerings are just that — offerings, not commands.

### Crowd Psychology
${score > 70
    ? 'The prevailing bullish sentiment suggests investors may be paying a "popularity premium." Graham warned against following the crowd during periods of euphoria, as this is precisely when margin of safety erodes and speculative risk increases.'
    : score < 30
    ? 'The widespread pessimism may be creating a contrarian opportunity. Graham emphasized that the best investments are often found when "the blood is running in the streets" — when Mr. Market is at his most despondent.'
    : 'Market participants show balanced views, neither overly optimistic nor pessimistic. This neutral stance allows for rational analysis without the distortion of extreme crowd psychology.'
  }

### Graham's Advice
${score > 70
    ? 'Graham would counsel patience here. "The intelligent investor should recognize that market enthusiasm usually signals danger, not opportunity." Wait for Mr. Market to offer a more reasonable price.'
    : score < 30
    ? 'Graham would see potential opportunity: "You are neither right nor wrong because the crowd disagrees with you. You are right because your data and reasoning are right." If fundamentals support the investment, this fear-driven discount could be advantageous.'
    : 'With balanced sentiment, Graham would say to focus on intrinsic value calculations rather than crowd behavior. The current mood neither enhances nor diminishes the investment case.'
  }`;
}
