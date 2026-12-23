// ============================================
// Alladin – Web Search & RAG Scraper Client
// ============================================
// Performs real Web Scraping of live news pages to retrieve
// contextual paragraphs (RAG) for LLM analysis.
// Returns nothing when no real result can be found.
// ============================================

import axios from 'axios';

export interface SearchResult {
  title: string;
  url: string;
  content: string;
  score: number;
}

/**
 * scrapeArticleText – Scrapes the HTML at a given URL and extracts <p> paragraph contents.
 */
export async function scrapeArticleText(url: string): Promise<string> {
  try {
    const { data } = await axios.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5',
      },
      timeout: 5000,
    });

    // Simple regex parser to scrape paragraph text
    const paragraphRegex = /<p>([\s\S]*?)<\/p>/g;
    let match;
    const paragraphs: string[] = [];
    
    while ((match = paragraphRegex.exec(data)) !== null && paragraphs.length < 5) {
      const pText = match[1]
        .replace(/<[^>]*>/g, '') // Strip inline html elements
        .replace(/\s+/g, ' ')   // Normalize white spaces
        .trim();
      
      if (pText.length > 60 && !pText.toLowerCase().includes('cookie') && !pText.toLowerCase().includes('javascript')) {
        paragraphs.push(pText);
      }
    }
    
    return paragraphs.join('\n\n');
  } catch (err) {
    // Silently handle block/timeout and let the pipeline proceed
    return '';
  }
}

/**
 * Searches web pages with Tavily. Null when it is not set up or not answering
 * (a used-up plan, for example), so callers can tell that from "no results".
 */
export async function searchPages(query: string, maxResults = 3): Promise<SearchResult[] | null> {
  const key = process.env.TAVILY_API_KEY;
  if (!key || key === 'tvly-your-tavily-key-here') return null;
  try {
    const { data } = await axios.post(
      'https://api.tavily.com/search',
      {
        api_key: key,
        query,
        max_results: maxResults,
        search_depth: 'advanced',
        include_answer: false,
      },
      { timeout: 15000 }
    );

    return (data.results || []).map(
      (r: { title: string; url: string; content: string; relevance_score: number }) => ({
        title: r.title,
        url: r.url,
        content: r.content || '',
        score: r.relevance_score || 0.5,
      })
    );
  } catch (err) {
    // The full error contains the request, API key included. Log only the message.
    console.error('[Search] Tavily search failed:', err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * Search the web using Tavily or Google News RSS scraper.
 */
export async function searchWeb(query: string, maxResults = 3): Promise<SearchResult[]> {
  const pages = await searchPages(query, maxResults);
  if (pages) return pages;

  // Fallback / Default: Web scrape Google News RSS feed for real live articles
  try {
    const { data } = await axios.get(
      `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`,
      {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        timeout: 8000,
      }
    );

    const results: SearchResult[] = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/g;
    let match;

    while ((match = itemRegex.exec(data)) !== null && results.length < maxResults) {
      const itemContent = match[1];
      const titleMatch = itemContent.match(/<title>([\s\S]*?)<\/title>/);
      const linkMatch = itemContent.match(/<link>([\s\S]*?)<\/link>/);

      const title = titleMatch ? titleMatch[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim() : '';
      const link = linkMatch ? linkMatch[1].trim() : '';

      if (title && link) {
        // Scrape article text content for true RAG
        const scrapedText = await scrapeArticleText(link);
        
        results.push({
          title,
          url: link,
          content: scrapedText,
          score: 0.9,
        });
      }
    }

    if (results.length > 0) return results;
  } catch (err) {
    console.error('[Scraper RAG] Scrape process failed:', err instanceof Error ? err.message : err);
  }

  return [];
}
