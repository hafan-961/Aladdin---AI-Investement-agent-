// ============================================
// Alladin – Shared LLM Factory
// ============================================
// Centralises ChatOpenAI creation so every node uses a consistent
// configuration.  Auto-detects the LLM provider from the API key
// format so Vercel deployments only need OPENAI_API_KEY set.
//
// Supported auto-detection:
//   gsk_*  → Groq   (https://api.groq.com/openai/v1)
//   sk-*   → OpenAI (default)
//
// To deploy on Vercel, add these environment variables:
//   OPENAI_API_KEY  — your Groq or OpenAI key
//   OPENAI_BASE_URL — https://api.groq.com/openai/v1  (Groq only)
//   LLM_MODEL       — llama-3.3-70b-versatile         (Groq only)
//
// Optional second provider, used whenever the first one fails
// (rejected key, rate limit, outage, timeout):
//   LLM_FALLBACK_API_KEY
//   LLM_FALLBACK_BASE_URL — optional, auto-detected like the primary
//   LLM_FALLBACK_MODEL    — optional, auto-detected like the primary
// ============================================

import type { BaseLanguageModelInput } from '@langchain/core/language_models/base';
import type { AIMessageChunk } from '@langchain/core/messages';
import type { Runnable } from '@langchain/core/runnables';
import { ChatOpenAI } from '@langchain/openai';

/** Provider configuration resolved from the API key. */
interface ProviderConfig {
  baseURL: string | undefined;
  defaultModel: string;
}

/**
 * Auto-detect the LLM provider from the API key prefix.
 * This removes the need to manually set OPENAI_BASE_URL and LLM_MODEL
 * on hosting platforms like Vercel when using a Groq key.
 */
function detectProvider(apiKey: string): ProviderConfig {
  if (apiKey.startsWith('AQ.') || apiKey.startsWith('AIza')) {
    return {
      baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
      defaultModel: 'gemini-3.5-flash-lite',
    };
  }
  if (apiKey.startsWith('gsk_')) {
    return {
      baseURL: 'https://api.groq.com/openai/v1',
      defaultModel: 'llama-3.3-70b-versatile',
    };
  }
  // Default: OpenAI
  return {
    baseURL: undefined,
    defaultModel: 'gpt-4o-mini',
  };
}

interface LLMEndpoint {
  apiKey: string;
  baseURL: string | undefined;
  model: string;
}

/** Configured providers in the order they should be tried. */
function getEndpoints(): LLMEndpoint[] {
  const env = process.env;
  const configured = [
    { apiKey: env.OPENAI_API_KEY, baseURL: env.OPENAI_BASE_URL, model: env.LLM_MODEL },
    { apiKey: env.LLM_FALLBACK_API_KEY, baseURL: env.LLM_FALLBACK_BASE_URL, model: env.LLM_FALLBACK_MODEL },
  ];

  return configured.flatMap(({ apiKey, baseURL, model }) => {
    if (!apiKey) return [];
    const detected = detectProvider(apiKey);
    // Explicit env vars override auto-detection
    return [{ apiKey, baseURL: baseURL || detected.baseURL, model: model || detected.defaultModel }];
  });
}

/**
 * Returns true when an LLM API key is configured.
 */
export function isLLMAvailable(): boolean {
  return getEndpoints().length > 0;
}

/**
 * Create a chat model with the project's standard configuration.
 * Returns `null` when no API key is configured — callers use fallbacks.
 *
 * @param opts.temperature – sampling temperature (default 0.3)
 * @param opts.maxTokens   – max output tokens   (default 1200)
 * @param opts.timeout     – per-attempt timeout in ms (default 30s), so a
 *                           hanging provider cannot stall the pipeline
 */
export function createLLM(
  opts: { temperature?: number; maxTokens?: number; timeout?: number } = {}
): Runnable<BaseLanguageModelInput, AIMessageChunk> | null {
  const endpoints = getEndpoints();
  if (endpoints.length === 0) {
    console.warn('[LLM] OPENAI_API_KEY not set — add it to your Vercel environment variables.');
    return null;
  }

  const [primary, ...fallbacks] = endpoints.map(({ apiKey, baseURL, model }) => {
    console.log(`[LLM] Creating instance — model: ${model}, base: ${baseURL || 'OpenAI default'}`);
    return new ChatOpenAI({
      openAIApiKey: apiKey,
      modelName: model,
      temperature: opts.temperature ?? 0.3,
      maxTokens: opts.maxTokens ?? 1200,
      timeout: opts.timeout ?? 30_000,
      maxRetries: 2,
      configuration: baseURL ? { baseURL } : undefined,
    });
  });

  return fallbacks.length > 0 ? primary.withFallbacks(fallbacks) : primary;
}
