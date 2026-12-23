// ============================================
// Alladin – Company Suggestions ("Did you mean…?")
// ============================================

'use client';

import React from 'react';
import type { CompanyLookup, CompanyResolution, CompanySuggestion } from '@/lib/agents/state';

type OnSearch = (query: string, lookup?: CompanyLookup) => void;

const linkClass = 'font-medium text-[#1a73e8] dark:text-[#8ab4f8] hover:underline';

/** Full-width choices, shown when the search could not settle on one company. */
export function SuggestionList({ suggestions, onSearch }: { suggestions: CompanySuggestion[]; onSearch: OnSearch }) {
  return (
    <div className="space-y-2">
      {suggestions.map((s) => (
        <button
          key={s.ticker}
          onClick={() => onSearch(s.name, { ticker: s.ticker })}
          className="flex items-center justify-between gap-3 w-full px-4 py-3 rounded-lg border border-[#e0e0e0] dark:border-[#3c4043] bg-white dark:bg-[#1e1e1e] hover:bg-[#f8f9fa] dark:hover:bg-[#303134] transition-colors text-left"
        >
          <span className="text-[13px] font-medium text-[#202124] dark:text-[#f1f3f4] truncate">{s.name}</span>
          <span className="text-xs text-[#5f6368] dark:text-[#bdc1c6] flex-shrink-0">
            {[s.ticker, s.exchange].filter(Boolean).join(' • ')}
          </span>
        </button>
      ))}
    </div>
  );
}

/** One-line notice above a report, so a corrected spelling is never silent. */
export function ResolutionNotice({ resolution, companyName, onSearch }: {
  resolution: CompanyResolution;
  companyName: string;
  onSearch: OnSearch;
}) {
  const { corrected, typed, suggestions } = resolution;
  if (!corrected && suggestions.length === 0) return null;

  return (
    <div className="mb-5 px-4 py-3 rounded-lg bg-[#e8f0fe] dark:bg-[#1f2d3d] text-[13px] text-[#202124] dark:text-[#f1f3f4] space-y-1">
      {corrected && (
        <p>
          Showing results for <strong>{companyName}</strong> – search instead for{' '}
          <button onClick={() => onSearch(typed, { exact: true })} className={linkClass}>
            {typed}
          </button>
        </p>
      )}
      {suggestions.length > 0 && (
        <p>
          Did you mean{' '}
          {suggestions.map((s, i) => (
            <React.Fragment key={s.ticker}>
              {i > 0 && ', '}
              <button onClick={() => onSearch(s.name, { ticker: s.ticker })} className={linkClass}>
                {s.name}
              </button>
            </React.Fragment>
          ))}
          ?
        </p>
      )}
    </div>
  );
}
