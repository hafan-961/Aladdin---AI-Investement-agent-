# 🧞 Aladdin – AI Investment Research Agent

> A production-grade, Graham-style AI investment research agent that delivers detailed research reports with clear **Invest / Pass** decisions, grounded in Benjamin Graham's "The Intelligent Investor" principles.

**Built for the InsideIIM × Altuni AI Labs Take-Home Assignment.**

![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)
![TypeScript](https://img.shields.io/badge/TypeScript-5-blue?logo=typescript)
![LangChain](https://img.shields.io/badge/LangChain-0.3-green?logo=chainlink)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-38bdf8?logo=tailwindcss)
![License](https://img.shields.io/badge/License-MIT-yellow)

---

## 📋 Overview

Aladdin is a **multi-agent AI system** that performs comprehensive investment analysis by running four specialist analysts in parallel and handing their full reports to a final decision agent:

1. **Data Fetcher** — Works out which company was meant (even when misspelled), then fetches its profile, financial metrics, history, and news
2. **Fundamental Analyst** — Evaluates against Graham's 10-point defensive investor checklist (P/E, P/B, D/E, current ratio, etc.)
3. **Sentiment Analyst (Mr. Market)** — Scores up to 20 recent headlines as good, bad or neutral news to describe the market's emotional temperature
4. **Geopolitics & Macro Analyst** — Assesses tariffs, regulations, government policies, and macroeconomic indicators via web search RAG
5. **Valuation Expert** — Calculates intrinsic value using Graham's Revised Formula & simplified DCF, then computes Margin of Safety
6. **Final Decision Maker** — Synthesizes all inputs into a hedge-fund-quality investment report with an Invest/Pass verdict

---
### Watch how it works

<p align="center">
  <a href="https://youtu.be/rpyksUb-5NY">
    <img src="https://img.youtube.com/vi/rpyksUb-5NY/maxresdefault.jpg" alt="Watch the video" width="560">
  </a>
</p>

---


### Key Features

- ⚡ **Parallel Agents**: All four analysts run at the same time, and one failing analyst never stops the others
- ✍️ **Typo-Tolerant Search**: "appel" or "tata moters" still finds the right company, and unclear names get a "Did you mean…?" list
- 🎯 **Graham Framework**: Margin of Safety, intrinsic value, Mr. Market sentiment, defensive vs. enterprising investor classification
- 📊 **Visual Dashboard**: Metric cards, live price chart, revenue and earnings charts, sentiment gauge, risk heatmap, scenario analysis (Bull/Base/Bear)
- 💬 **Chat Follow-up**: Session memory for asking Aladdin follow-up questions about any report
- 📄 **PDF Export**: Download styled investment reports
- 🔍 **RAG Pipeline**: Live web search for geopolitical and sentiment context
- 🛡️ **Layered Fallbacks**: A backup LLM provider, several market data sources, and template reports when no LLM is available
- ☁️ **Vercel-Ready**: Optimized for deployment on Vercel

---

## 🚀 How to Run It

### Prerequisites

- **Node.js** ≥ 20.9
- **npm** ≥ 9.x

### Quick Start

```bash
# 1. Clone the repository
git clone https://github.com/hafan-961/Aladdin---AI-Investement-agent-.git
cd Aladdin---AI-Investement-agent-

# 2. Install dependencies
npm install --legacy-peer-deps

# 3. Create .env.local with your API keys
cat > .env.local <<'ENV'
OPENAI_API_KEY=your-openai-groq-or-gemini-key
FINNHUB_API_KEY=your-finnhub-key
TAVILY_API_KEY=your-tavily-key
ENV

# 4. Start the development server
npm run dev

# 5. Open http://localhost:3000
```

### Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `OPENAI_API_KEY` | **Recommended** | Key for the main LLM. OpenAI, Groq (`gsk_…`) and Google Gemini keys all work; the provider is detected from the key |
| `OPENAI_BASE_URL` / `LLM_MODEL` | Optional | Override the detected endpoint or model |
| `LLM_FALLBACK_API_KEY` | Optional | Second LLM provider, used when the first one fails (rejected key, rate limit, outage, timeout) |
| `LLM_FALLBACK_BASE_URL` / `LLM_FALLBACK_MODEL` | Optional | Override the detected endpoint or model of the second provider |
| `FINNHUB_API_KEY` | Optional | US company profiles and metrics, plus backup quotes and company search |
| `TAVILY_API_KEY` | Optional | Web search for the RAG steps and private companies (Google News is used without it) |
| `CORPORATE_BOND_YIELD` | Optional | Fixes the bond yield in the Graham formula for US stocks, instead of the current published one |

> **Note**: Market data is fetched live and needs no key. Without a working LLM key the numbers are still calculated, but the written analysis comes from built-in templates instead of AI.

LLM calls can be traced with Datadog LLM Observability: set the `DD_*` variables in `.env.local` and start the app with `npm run dev:trace`.

### Deploy to Vercel

```bash
npm run build  # Verify build succeeds
vercel deploy  # Deploy to Vercel (set env vars in Vercel dashboard)
```

---

## 🏗️ How It Works

### Architecture

```
┌──────────────────────────────────────────────────────────────┐
│                     Next.js Frontend                         │
│  ┌──────────┐  ┌──────────────┐  ┌──────────────────────┐    │
│  │  Search   │  │  Dashboard   │  │   Chat Sidebar       │   │
│  │  Hero     │  │  (Tabs)      │  │   (Session Memory)   │   │
│  └──────────┘  └──────────────┘  └──────────────────────┘    │
├──────────────────────────────────────────────────────────────┤
│                    API Routes                                │
│    /api/analyze    /api/chat    /api/chart    /api/quotes    │
├──────────────────────────────────────────────────────────────┤
│                    Agent Pipeline                            │
│  ┌──────────────────────────────────────────────────────┐    │
│  │  START → Company Resolver → Data Fetcher             │    │
│  │           ├→ Fundamental Analyst (Graham Checklist)  │    │
│  │           ├→ Sentiment Analyst (Mr. Market)          │    │
│  │           ├→ Geopolitics Analyst (Macro/RAG)         │    │
│  │           └→ Valuation Expert (Graham Formula/DCF)   │    │
│  │                       ↓ Join (all four reports)      │    │
│  │             Decision Maker → END                     │    │
│  └──────────────────────────────────────────────────────┘    │
├──────────────────────────────────────────────────────────────┤
│                    External APIs                             │
│  Data:   Yahoo · Finnhub · StockAnalysis · Screener.in       │
│  Search: Tavily · Google News                                │
│  LLM:    OpenAI / Groq / Gemini + optional backup provider   │
└──────────────────────────────────────────────────────────────┘
```

### Agent Workflow

```mermaid
graph TD
    START([Start]) --> Resolver[Company Resolver]
    Resolver --> |Unclear name| Ask(["Did you mean…?"])
    Resolver --> |Company found| Fetcher[Data Fetcher]
    
    Fetcher --> |Parallel| FundNode[Fundamental Analyst]
    Fetcher --> |Parallel| SentNode[Sentiment Analyst - Mr. Market]
    Fetcher --> |Parallel| GeoNode[Geopolitics & Macro Analyst]
    Fetcher --> |Parallel| ValNode[Valuation Expert]
    
    FundNode --> Join{Join Results}
    SentNode --> Join
    GeoNode --> Join
    ValNode --> Join
    
    Join --> DecisionNode[Final Decision Maker]
    DecisionNode --> END([End])
```

### Finding the Right Company

| You type | What happens |
|----------|--------------|
| `apple`, `TCS`, `share price of apple` | Opens the company directly |
| `appel`, `tata moters`, `hdfc bnk` | Corrects the spelling and says so above the report |
| `micosof` | Not certain enough, so it asks "Did you mean Microsoft?" |
| `stripe` | No stock listing, so it gets a private company report |

The resolver checks a built-in list of about 100 well-known US and Indian companies, then Yahoo Finance search (Finnhub if Yahoo is down). If neither recognizes the name, it combines Yahoo's fuzzy search, a word-by-word search, and the LLM. No single source is trusted: a match must resemble what was typed, and a company suggested by the LLM must exist in a symbol search.

### Valuation Models

1. **Graham's Revised Formula**: `V = EPS × (8.5 + 2g) × 4.4 / Y`
   - 8.5 = P/E for zero-growth company
   - g = expected growth rate
   - Y = current bond yield: AAA corporate bonds for US stocks (St. Louis Fed), the 10-year government bond for Indian stocks (OECD)

2. **Simplified cash-flow value**: `FCF per share × 15 × (1 + 5g)`, with growth capped at 20%. This is a quick stand-in for a full DCF

3. **Margin of Safety**: `MoS = (Intrinsic Value - Current Price) / Intrinsic Value × 100%`
   - Graham recommends ≥ 30% for defensive investors

---

## 🎯 Key Decisions & Trade-offs

| Decision | Rationale |
|----------|-----------|
| **Promise.all for parallel nodes** | LangGraph.js graph compilation has version compatibility challenges; Promise.all provides equivalent fan-out parallelism with simpler debugging |
| **Fuzzy matching in code, LLM second** | Spelling correction keeps working when the LLM is down, and an LLM can never invent a ticker because every suggestion is verified |
| **Layered fallbacks** | Free data and LLM tiers fail often, so each step has a backup and the app still runs without any keys |
| **Browser print API for PDF** | Avoids heavy `@react-pdf/renderer` dependency (which has Node.js compatibility issues in Next.js). Browser print produces clean, styled PDFs |
| **In-memory chat sessions** | For a take-home assignment, in-memory storage avoids external database dependencies. Production would use Redis/Postgres |
| **Graham Formula + simplified DCF** | Graham's formula is the core valuation model per requirements. A simplified cash-flow value supplements it. Production would use full WACC/CAPM-based DCF |
| **Several market data sources** | Yahoo for quotes, StockAnalysis for both markets, backed by Finnhub for US stocks and Screener.in for Indian ones. Growth comes from Finnhub (US) and Screener.in (India). Indian figures use the whole group's accounts where the company publishes them |
| **Tailwind CSS v4** | Latest version with native CSS integration, faster builds, and better DX |

---

## 🚧 Current Limitations

- The sentiment score counts good and bad words in headlines, so it can misread unusual wording. Social media is not included
- Inflation and bond yields are published monthly and GDP yearly, so they lag. A figure that cannot be loaded is left out
- Private companies get facts, sources and news only, with no valuation or verdict. Without Tavily and the LLM, less is found
- Figures that no source reports are shown as missing. With no growth figure, the valuation assumes 5% a year; with no price from any source, it uses a placeholder price
- Companies with losses and negative cash flow cannot be valued, so without the LLM their verdict is always PASS
- When no yearly history is available, the revenue and earnings charts show estimates
- The valuation treats the latest 12 months' earnings as normal and recent sales growth as lasting, so one-off gains and mergers can make a stock look cheap
- No free source publishes India's AAA corporate bond yield. The government bond pays slightly less, which makes Indian stocks look slightly cheaper
- Chat history is kept in memory and is lost when the server restarts

---

## 📊 Example Runs

> These examples are from an earlier version. Prices and verdicts change with live data.

### 1. Apple (AAPL)

```
Decision: 🔴 pass
Graham Score: 50/100 (5/10 criteria passed)
Margin of Safety: -15.3% (negative — overvalued by Graham standards)
Sentiment: 68/100 (Greed)
Key Issues: P/E of 28.5 exceeds Graham's 20x limit, P/B of 45.2 far exceeds 2.5x threshold
Graham's Take: "While Apple demonstrates exceptional earnings quality and market dominance, 
the current valuation leaves no margin of safety for the defensive investor."
```

### 2. Tesla (TSLA)

```
Decision: 🔴 PASS
Graham Score: 40/100 (4/10 criteria passed)
Margin of Safety: -42.7% (deeply negative)
Sentiment: 72/100 (Greed)
Key Issues: P/E of 62.3 is speculative territory, no dividend record
Graham's Take: "Tesla represents pure speculation rather than investment by Graham's standards. 
The market price implies perfection — there is no room for error."
```

### 3. Reliance Industries (RELIANCE.NS)

```
Decision: 🟢 Invest
Graham Score: 60/100 (6/10 criteria passed)
Margin of Safety: 8.2% (positive but below 30% threshold)
Sentiment: 55/100 (Neutral)
Key Issues: P/B within range, low D/E, but P/E slightly above Graham's threshold
Graham's Take: "Reliance shows strong fundamentals with conservative leverage. 
A 10-15% price correction would create an attractive entry point for the defensive investor."
```

---

## 🔮 What I Would Improve With More Time

1. **Train specialised Transformer Model** — I will train a transformer model from scratch using only historical stock market price data to predict price direction and momentum. The goal is to learn market patterns and trends that can help determine the optimal times to buy, sell, or hold a stock for investment decisions.

2. **Streaming responses** — Stream the analysis progress in real-time using Server-Sent Events or WebSockets
3. **Persistent vector store** — Use Pinecone or Supabase pgvector for RAG over company filings (10-K, quarterly reports)
4. **More LLM providers** — Add Anthropic Claude and local Ollama alongside OpenAI, Groq, and Gemini
5. **Historical comparison** — Show how Graham metrics have trended over 5-10 years (not just point-in-time)
6. **Portfolio mode** — Analyze multiple stocks and build a diversified Graham portfolio
7. **Automated alerts** — Set price targets and get notified when Margin of Safety reaches 30%+
8. **Authentication & saved reports** — User accounts with report history and comparison tools


---

## 🤖 LLM Chat Transcripts & Development Logs

Excerpts from the design conversations. Some early ideas changed during development.

### Chat Log 1: Architecture Design (Snippet)

```
User: Design a multi-agent investment analysis system using LangGraph.js
AI: I recommend a Directed Acyclic Graph (DAG) with the following nodes:
1. Data Fetcher (entry point) → resolves ticker, fetches financials
2. Four parallel analysts: Fundamentals, Sentiment, Geopolitics, Valuation
3. Final Decision Maker (aggregator)

The key insight is that analysts can run in parallel since they only depend 
on the fetcher output, not on each other. This reduces total latency from 
~5 sequential LLM calls to ~2 (fetcher + parallel analysts + decision).
```

### Chat Log 2: Graham Valuation Formula

```
User: How should I implement Graham's intrinsic value formula?
AI: Graham's revised formula is: V = EPS × (8.5 + 2g) × 4.4/Y

Where:
- EPS = trailing twelve months earnings per share
- 8.5 = the P/E ratio Graham assigned to a zero-growth company
- g = reasonably expected 7-10 year growth rate
- 4.4 = the average yield of AAA corporate bonds in 1962 (Graham's baseline)
- Y = the current yield on AAA corporate bonds

For implementation, I'd recommend capping g at 15% to avoid speculation, 
and using the current AAA bond yield (approximately 4.4-5.0%).

Margin of Safety = (V - Current Price) / V × 100%
Graham recommends buying only when MoS exceeds 30%.
```

### Chat Log 3: Error Handling Strategy

```
User: How should we handle API failures gracefully?
AI: I recommend a layered fallback strategy:
1. Primary: Finnhub API for real-time data
2. Fallback: Comprehensive mock data for major companies (AAPL, TSLA, RELIANCE)
3. Generic fallback: Randomized but realistic financial metrics for unknown companies
4. Each agent node wrapped in try-catch with safeRun() helper
5. One node failure doesn't crash the pipeline — others continue
6. Decision maker works with partial data if necessary
7. added rate limiting in grok api 
```

---

## 📄 License

MIT License. This project is for educational purposes.

---

## ⚠️ Disclaimer

**This application is for educational and demonstration purposes only. It does NOT constitute financial advice, investment recommendation, or solicitation to buy or sell any security. Always consult a qualified financial advisor before making investment decisions.**

---

Built with ❤️ using Next.js, LangChain.js, TypeScript, and Benjamin Graham's timeless wisdom.
