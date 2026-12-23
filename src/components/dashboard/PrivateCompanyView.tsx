// ============================================
// Alladin – Private Company View
// ============================================
// Shown instead of the dashboard for unlisted companies: only what was found,
// each item with its source. Empty sections are left out.
// ============================================

'use client';

import React from 'react';
import { ExternalLink, Info, Shield } from 'lucide-react';
import type { CompanyProfile, PrivateCompanyReport } from '@/lib/agents/state';
import { NewsList } from './NewsList';

interface PrivateCompanyViewProps {
  company: CompanyProfile;
  report: PrivateCompanyReport;
  actions?: React.ReactNode;
}

export function PrivateCompanyView({ company, report, actions }: PrivateCompanyViewProps) {
  const { overview, facts, excerpts, newsItems, isLimited, searchFailed, note } = report;
  const isEmpty = !overview && facts.length === 0 && excerpts.length === 0 && newsItems.length === 0;

  return (
    <div className="animate-slide-up max-w-3xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-normal text-[#202124] dark:text-[#f1f3f4]">{company.name}</h1>
          <p className="text-sm text-[#5f6368] dark:text-[#bdc1c6] mt-1">
            {['Private company', company.industry, company.country].filter(Boolean).join(' • ')}
          </p>
        </div>
        {!isEmpty && actions}
      </div>

      {isLimited && (
        <div className="p-4 rounded-xl border border-[#e0e0e0] dark:border-[#3c4043] bg-[#f8f9fa] dark:bg-[#1e1e1e] flex items-start gap-3">
          <Info className="w-5 h-5 text-[#1a73e8] dark:text-[#8ab4f8] flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-medium text-[#202124] dark:text-[#f1f3f4]">
              Not much information is available about {company.name}
            </p>
            <p className="text-[13px] text-[#5f6368] dark:text-[#bdc1c6] mt-1">
              {searchFailed
                ? 'Web search is unavailable right now, so there may be more. Please try again later.'
                : isEmpty
                ? 'We found nothing reliable about a company with this name. Check the spelling, or try its full name.'
                : 'Below is everything we could find.'}
            </p>
          </div>
        </div>
      )}

      {overview && (
        <Section title="Overview">
          <div className="p-5">
            <p className="text-sm leading-relaxed text-[#3c4043] dark:text-[#e8eaed]">{overview.text}</p>
            <SourceLink title={overview.source} url={overview.url} />
          </div>
        </Section>
      )}

      {facts.length > 0 && (
        <Section title="Key Facts">
          <dl className="divide-y divide-[#eeeeee] dark:divide-[#3c4043]">
            {facts.map((fact) => (
              <div key={fact.label} className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-4 px-4 py-2.5">
                <dt className="text-[13px] text-[#5f6368] dark:text-[#bdc1c6] sm:w-40 flex-shrink-0">{fact.label}</dt>
                <dd className="text-[13px] font-medium text-[#202124] dark:text-[#f1f3f4] flex-1 min-w-0 break-words">
                  {/^https?:\/\//.test(fact.value) ? (
                    <a href={fact.value} target="_blank" rel="noopener noreferrer" className="text-[#1a73e8] dark:text-[#8ab4f8] hover:underline">
                      {fact.value.replace(/^https?:\/\/(www\.)?|\/$/g, '')}
                    </a>
                  ) : fact.value}
                </dd>
                <a
                  href={fact.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] text-[#9aa0a6] dark:text-[#80868b] hover:underline truncate sm:max-w-[160px]"
                >
                  {fact.source}
                </a>
              </div>
            ))}
          </dl>
        </Section>
      )}

      {excerpts.length > 0 && (
        <Section title="What Sources Say">
          <div className="divide-y divide-[#eeeeee] dark:divide-[#3c4043]">
            {excerpts.map((e) => (
              <div key={e.url} className="px-4 py-3">
                <p className="text-[13px] leading-relaxed text-[#3c4043] dark:text-[#e8eaed]">“{e.text}”</p>
                <SourceLink title={e.title} url={e.url} />
              </div>
            ))}
          </div>
        </Section>
      )}

      {newsItems.length > 0 && (
        <Section title="Recent News">
          <NewsList items={newsItems} />
        </Section>
      )}

      <div className="p-3 rounded-lg bg-[#fef7e0] dark:bg-[#2d2a1e] border border-[#fdd663] dark:border-[#e37400]/40 text-[#5f6368] dark:text-[#fdd663] text-xs flex items-start gap-2">
        <Shield className="w-4 h-4 text-[#e37400] dark:text-[#fdd663] flex-shrink-0 mt-0.5" />
        <span>{note} For information only, not financial advice.</span>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border border-[#e0e0e0] dark:border-[#3c4043] rounded-xl overflow-hidden bg-white dark:bg-[#1e1e1e]">
      <div className="px-4 py-3 bg-[#f8f9fa] dark:bg-[#1e1e1e] border-b border-[#e0e0e0] dark:border-[#3c4043]">
        <h2 className="text-sm font-semibold text-[#202124] dark:text-[#f1f3f4]">{title}</h2>
      </div>
      {children}
    </section>
  );
}

function SourceLink({ title, url }: { title: string; url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 mt-2 text-xs text-[#1a73e8] dark:text-[#8ab4f8] hover:underline max-w-full"
    >
      <ExternalLink className="w-3 h-3 flex-shrink-0" />
      <span className="truncate">{title}</span>
    </a>
  );
}
