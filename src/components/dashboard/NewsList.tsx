// ============================================
// Alladin – News List
// ============================================

import React from 'react';
import type { NewsItem } from '@/lib/agents/state';

export function NewsList({ items }: { items: NewsItem[] }) {
  if (items.length === 0) {
    return <p className="px-4 py-3 text-[13px] text-[#5f6368] dark:text-[#bdc1c6]">No recent headlines found.</p>;
  }

  return (
    <div className="divide-y divide-[#eeeeee] dark:divide-[#3c4043]">
      {items.slice(0, 8).map((news, i) => {
        const mood = news.sentiment > 0
          ? { mark: '▲', label: 'Good news', color: 'text-[#0d7d4d] dark:text-[#81c995]' }
          : news.sentiment < 0
          ? { mark: '▼', label: 'Bad news', color: 'text-[#c5221f] dark:text-[#f28b82]' }
          : { mark: '—', label: 'Neutral', color: 'text-[#5f6368] dark:text-[#bdc1c6]' };
        return (
          <a
            key={i}
            href={news.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-[#f8f9fa] dark:hover:bg-[#202124]/40 transition-colors"
          >
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-[#202124] dark:text-[#f1f3f4] line-clamp-2">{news.headline}</p>
              <p className="text-xs text-[#9aa0a6] dark:text-[#80868b] mt-0.5 line-clamp-1">{news.summary}</p>
            </div>
            <span className={`text-xs font-medium flex-shrink-0 ${mood.color}`} title={mood.label} aria-label={mood.label}>
              {mood.mark}
            </span>
          </a>
        );
      })}
    </div>
  );
}
