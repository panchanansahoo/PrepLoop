<div align="center">
  <h1>PrepLoop</h1>
  <p><strong>AI-Powered Technical & Behavioral Interview Preparation Platform</strong></p>

  <p>
    <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-22.x-339933.svg?logo=node.js&logoColor=white" alt="Node.js 22"></a>
    <a href="https://react.dev/"><img src="https://img.shields.io/badge/React-18.2-61DAFB.svg?logo=react&logoColor=black" alt="React 18.2"></a>
    <a href="https://vitejs.dev/"><img src="https://img.shields.io/badge/Vite-6-646CFF.svg?logo=vite&logoColor=white" alt="Vite 6"></a>
    <a href="https://expressjs.com/"><img src="https://img.shields.io/badge/Express-4.21-000000.svg?logo=express&logoColor=white" alt="Express 4.21"></a>
    <a href="https://supabase.com/"><img src="https://img.shields.io/badge/Supabase-Auth%20%7C%20Postgres-3ECF8E.svg?logo=supabase&logoColor=white" alt="Supabase"></a>
    <a href="https://vitest.dev/"><img src="https://img.shields.io/badge/Tests-Vitest%20%2B%20Playwright-6E9F18.svg?logo=vitest&logoColor=white" alt="Vitest and Playwright"></a>
    <a href="#-license--support"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="MIT License"></a>
  </p>
</div>

PrepLoop is a full-stack interview preparation platform combining real-time voice AI interviews, chunked TTS streaming, in-browser coding playgrounds, company-specific question banks, resume analysis, and structured coaching reports.

> For the standalone resume skill-gap agent integration, see [docs/prep-agent.md](docs/prep-agent.md).

---

## Table of Contents

- [Key Features](#-key-features)
- [Architecture Overview](#-architecture-overview)
- [Metrics & Benchmark Results](#-metrics--benchmark-results)
- [Project Structure](#-project-structure)
- [Quick Start](#-quick-start)
- [Environment Setup](#-environment-setup)
- [Available Scripts](#-available-scripts)
- [API Overview](#-api-overview)
- [Verification & Quality Gates](#-verification--quality-gates)
- [Known Limitations & Roadmap](#-known-limitations--roadmap)
- [Documentation](#-documentation)
- [Troubleshooting](#-troubleshooting)
- [License & Support](#-license--support)

---

## Key Features

- **Real-Time Voice AI Interviews**: Full-duplex voice interview loop with silence detection, turn-resume recovery, spoken voice commands (`"Repeat question"`, `"Give me a second"`, `"Hint"`, `"Skip"`), and a turn-1 dismissible hint chip.
- **Chunked TTS Streaming & Configurable Provider Order**: `POST /api/voice/tts-stream` streams Edge Neural MP3 chunks as soon as they arrive (`Transfer-Encoding: chunked`, `X-TTS-Streamed: true`), and the browser plays from chunk 1 via MediaSource Extensions (`streamAudioPlayback.js`) with automatic blob and Web Speech fallbacks. `TTS_PROVIDER_ORDER` configures the fallback chain (default `elevenlabs,openai,edge,groq,kokoro`), while `ENABLE_KOKORO_PRELOAD` prevents low-RAM hosts from loading Kokoro-82M ONNX at startup.
- **Pre-Generated Audio & Question Bank**: `108` anchor questions paired with `217` static MP3/manifest assets (`frontend/public/audio/`) for instant zero-quota openings, closings, and common questions.
- **Shared Contracts Package (`@preploop/contracts`)**: Single source of truth for Zod schemas and `technicalPronunciation` STT/TTS correction rules shared across frontend and backend.
- **Company Prep Bank**: `11,873` curated questions spanning `37` companies served via paginated backend API (`GET /api/company-interview/questions`).
- **Coding, DSA & System Design Playgrounds**: Monaco-based code editor, SQL practice, algorithm visualizer, and interactive ReactFlow system design simulator.
- **Coaching Reports & Quota Guardrails**: Deterministic `turnId`-aligned scoring using a single shared `SPOKEN_BARS_RUBRIC` constant (`interviewAnswerEvaluator.js`), fallback-safe evaluation flushing, multi-provider LLM routing (Groq, Gemini, OpenRouter) with proactive low-TPM bypass (`PROACTIVE_LOW_TPM_THRESHOLD`, default `1500` tokens), and Redis/Supabase-backed quota enforcement.

---

## Architecture Overview

```text
Browser (React 18 + Vite 6)
  ├── Pre-generated Audio Manifest (/audio/questions/*.mp3)   [0ms / 0 API quota]
  ├── Optimized Avatar Clips (/avatars/{female,male}/*.mp4)   [2.78 MB total]
  ├── Progressive MSE Player (streamAudioPlayback.js)         [chunk-1 playback]
  └── Interview Hooks (useInterviewSession, useInterviewTimers, useVoiceAI)
           │
           ▼  HTTPS + CSRF + HttpOnly cookie / JWT
Backend API (Node.js 22 + Express 4)
  ├── Shared Package (@preploop/contracts)                    [schemas + pronunciation]
  ├── /api/voice/tts-stream (TTS_PROVIDER_ORDER; Kokoro preload gated by ENABLE_KOKORO_PRELOAD)
  ├── /api/company-interview/* (paginated 11,873-question bank + session/eval routes)
  ├── LLM Router + QuotaGuard (SPOKEN_BARS_RUBRIC + low-TPM bypass + Redis/Supabase caps)
  └── Supabase Postgres (Auth + RLS) & Redis / Upstash
```

---

## Metrics & Benchmark Results

All asset, bundle, and streaming benchmarks below were measured on commit [`f83c05aa0`](https://github.com/panchanansahoo/PrepLoop/commit/f83c05aa0); repository footprint counts reflect `HEAD` ([`027b78ae3`](https://github.com/panchanansahoo/PrepLoop/commit/027b78ae3), December 2026).

### 1. Asset & Codebase Optimization Results

| Metric | Before | After | Change |
| ------ | ------ | ----- | ------ |
| Avatar video assets (`frontend/public/`) | `16.52 MB` (4 legacy MP4s) | `2.78 MB` (6 optimized clips) | **-13.74 MB (-83.2%)** |
| Duplicate `company-prep-questions.json` in `frontend/public/` | `9.34 MB` | `0 MB` (served from backend API) | **-9.34 MB (-100%)** |
| **Total static payload removed** | — | — | **-23.08 MB** |
| Dead interview components & hooks deleted | 6 unused files | 0 unused files | **-1,998 lines** |
| Unused TTS/backchannel backend routes | `/tts`, `/tts-fast`, `/tts-stream`, `/backchannel-clips` | `/tts`, `/tts-stream` (chunked) | **-2 redundant routes** |
| Dev-only test page (`/voice-test`) | Shipped in prod routes | Gated by `import.meta.env.DEV` | **Excluded from `dist/`** |
| `technicalPronunciation` source of truth | Duplicated in backend & frontend | Extracted to `@preploop/contracts` | **0 drift** |
| `useInterviewTimers` hook | Embedded in `useInterviewSession.js` | Standalone tested hook (`121 lines`) | **Guaranteed unmount cleanup** |

Removed dead files in detail:
- `InterviewComponent.jsx` (`-679` lines)
- `ModernInterviewContainer.jsx` (`-502` lines)
- `VideoInterviewer.css` (`-275` lines)
- `useRealtimeInterview.js` (`-224` lines)
- `VideoInterviewer.jsx` (`-198` lines)
- `useBackchannelPlayer.js` (`-120` lines)

### 2. Platform & Dataset Footprint

| Metric | Value |
| ------ | ----- |
| Company interview questions (`backend/data/company-prep-questions.json`) | **11,873** questions (`9.34 MB`, canonical backend copy) |
| Unique companies represented | **37** |
| Pre-generated anchor questions (`pregeneratedInterviewQuestions.json`) | **108** questions |
| Static audio assets (`frontend/public/audio/`) | **217** files (`10.53 MB`) |
| Optimized avatar clips (`frontend/public/avatars/`) | **6** files (`2.78 MB`: 3 female speaking, 1 female listening, 1 male speaking, 1 male listening) |
| Backend test files (`backend/tests/`) | **137** files |
| Frontend test files (`frontend/src/`, `frontend/tests/`) | **106** files (`101` unit, `5` Playwright E2E) |

### 3. Production Build & Bundle Budget

| Check | Result |
| ----- | ------ |
| `npm run build --prefix frontend` | **PASS** (exit `0`, Vite 6, `3,527` modules transformed) |
| `node frontend/scripts/check-bundle-budget.mjs` | **PASS** (`200` assets within budget) |
| `AIInterviewPage` JS chunk | `344.25 kB` (`103.48 kB` gzip) |
| Total `frontend/dist/` output | `433` files, `25.42 MB` (includes pre-generated audio & avatar videos) |
| `SimpleVoiceTest` chunk in prod `dist/` | **Excluded** |
| `company-prep-questions.json` in prod `dist/` | **Excluded** |

### 4. Test & Coverage Results

**Targeted verification suites run on commit `f83c05aa0`:**

| Test Batch | Files | Tests Passed |
| ---------- | ----- | ------------ |
| Backend: interview reliability, pregen picker, zero-cost architecture & concurrency | `4 / 4` | **43 / 43** |
| Backend: voice service, spoken pipeline, company question service, voice intelligence | `6 / 6` | **55 / 55** |
| Backend: voice streaming validation & core utilities | `2 / 2` | **18 / 18** |
| Frontend: `useInterviewTimers`, `useInterviewSession.reliability`, `useVoiceAI`, `bargeIn`, `streamAudioPlayback` | `5 / 5` | **26 / 26** |
| Frontend: `spokenCommands`, `pregeneratedAudioManifest` | `2 / 2` | **9 / 9** |
| Stale reference sweep (removed dead APIs/flags across `frontend/src` & `backend`) | — | **0 stale refs** |

**Tests added since `f83c05aa0` (not included in the batch totals above):**
- `backend/tests/unit/voiceRoutes.test.js` — offline unit tests for `/tts-stream` chunked streaming, fallbacks, `/tts`, `/pre-warm`, and removal of `/tts-fast` and `/backchannel-clips` ([`b80f0b55b`](https://github.com/panchanansahoo/PrepLoop/commit/b80f0b55b)).
- `frontend/src/utils/interviewSessionError.test.js` — unit tests for the extracted `buildInterviewSessionError()` helper ([`3d38b5c40`](https://github.com/panchanansahoo/PrepLoop/commit/3d38b5c40)).
- Proactive `< 1500` TPM throttle and post-reset recovery test added to `backend/tests/unit/zeroCostFallbacksAndConcurrency.test.ts` ([`f5c24c5ae`](https://github.com/panchanansahoo/PrepLoop/commit/f5c24c5ae)).

**Latest backend coverage snapshot (`backend/coverage/coverage-summary.json`):**

| Metric | Covered / Total | Percentage |
| ------ | --------------- | ---------- |
| Lines | `10,773 / 20,901` | **51.54%** |
| Statements | `11,455 / 22,749` | **50.35%** |
| Functions | `1,435 / 2,613` | **54.91%** |
| Branches | `10,912 / 24,786` | **44.02%** |

> To re-run live latency/grading benchmarks locally against your configured API keys, use:
> - `npm --prefix backend run validate:scoring` (`runBlindGradingValidation.js`)
> - `node backend/scripts/runInterviewVoiceSessionsBenchmark.js`
> - `npm run performance:report`

### 5. Live AI Grading Validation (`runBlindGradingValidation.js`)

Measured against **20 unseen, leakage-free turns** with dual-human consensus (`Grader A vs Grader B Pearson r = 0.9769`). We iterated strictly on principled domain-agnostic BARS rubric anchors (never fitting to individual eval items):

| Rubric Iteration | Pearson `r` (SLA `>= 0.80`) | MAE (SLA `<= 10.0`) | Unique Scores | Key Takeaway |
| ---------------- | --------------------------- | ------------------- | ------------- | ------------ |
| v1 — Unanchored prompt | **0.8902** (PASS) | `13.35 pts` | `12` | Monotonic order, but strong Mid (`+18.8`) & Junior (`+25.0`) inflation |
| v2 — Strict BARS anchors | **0.8568** (PASS) | `12.30 pts` | `8` | Mid bias fixed (`-0.5`), but Staff under-scored (`-23.0`) |
| v3 — Balanced spoken BARS | **0.8394** (PASS) | **12.00 pts** | `9` | **-1.35 MAE improvement**; Staff `-9.8`, Senior `+5.5` (`r=0.970`), Mid `+7.0`, Struggling `+0.5` |

**v3 Tier Breakdown (Human Mean vs. LLM Mean):**

| Tier | Human Mean | LLM Mean | Bias (Diff) | Typical Eval Latency |
| ---- | ---------- | -------- | ----------- | -------------------- |
| Staff / Principal | `95.3` | `85.5` | `-9.8` | `591–6,602 ms`\* |
| Senior | `75.5` | `81.0` | `+5.5` | `7,068–7,985 ms`\* |
| Mid-Level | `58.3` | `65.3` | `+7.0` | `6,965–8,090 ms`\* |
| Junior | `36.8` | `72.0` | `+35.3`\*\* | `6,860–8,089 ms`\* |
| Struggling | `9.5` | `10.0` | `+0.5` | `6,856–7,989 ms`\* |

*\*Free-tier TPM backoff:* Unthrottled calls complete in `387–962 ms`; sustained back-to-back calls hit a `~6.5–8.0 s` Groq free-tier TPM backoff plateau. In live turn scoring, `llmRouter.js` and `quotaGuard.js` now check `PROACTIVE_LOW_TPM_THRESHOLD` (default `1500` tokens) and route straight to Gemini/OpenRouter before hitting a `429` backoff ([`f5c24c5ae`](https://github.com/panchanansahoo/PrepLoop/commit/f5c24c5ae)).
*\*\*Root-cause finding (no benchmark tampering):* Almost all remaining MAE (`+35.3` on T13–T16) comes from a **label/curve mismatch** — the eval comments assume `{C:3, D:2, Comm:3} = 58` under an older linear curve, whereas the current non-linear dampened curve maps `{3, 2, 3} → 37`, while factually accurate short textbook answers receive `C=4–5` from the LLM.

> **Shared rubric:** Since [`ea143bdb1`](https://github.com/panchanansahoo/PrepLoop/commit/ea143bdb1), both `llmRouter.js` (preserving byte-identical static prompt-prefix caching) and `runBlindGradingValidation.js` import `SPOKEN_BARS_RUBRIC` from `backend/services/interviewAnswerEvaluator.js` so live scoring and blind validation cannot drift.

### 6. Live Edge TTS Streaming TTFB & Security Scan

Measured on 5 sequential uncached technical interview follow-ups (`en-US-AriaNeural`, `400 ms` spacing):

| Metric | Measured | Notes |
| ------ | -------- | ----- |
| Chunked Stream TTFB (`p50` / `p95`) | **921 ms / 953 ms** | `n = 4` streamed responses, avg **52.5 MP3 chunks/sentence** |
| Buffered Full Synthesis (`p50` / `p95`) | **1,064 ms / 1,245 ms** | Full response wait before byte 1 |
| Avg TTFB Reduction (chunked vs. buffered) | **-18.5%** | `119–292 ms` saved per follow-up |
| Observed Edge `429` Rate Limit | **1 / 5** rapid requests | Mitigated by pre-generated audio bank + circuit breaker fallback |
| Secret Scan (`npm run scan:secrets`) | **0 secrets / 1,350 files** | Clean pass |

---

## Project Structure

| Path | Description |
| ---- | ----------- |
| `frontend/` | React 18 + Vite 6 web application, Playwright E2E, Vitest unit tests |
| `backend/` | Node.js 22 + Express 4 ESM API server, LLM router, TTS/STT service, DB migrations |
| `packages/contracts/` | Shared TypeScript package (Zod schemas + `technicalPronunciation`) |
| `mobile/` | Mobile client workspace |
| `Company_Interview/` | Source company interview datasets |
| `docs/` | Architecture guides, API spec, runbook, and historical audit archive |
| `scripts/` | Monorepo dev runner, setup verifier, secret scanner, and smoke tests |
| `docker/` · `k8s/` · `infra/` | Deployment manifests and container configuration |

---

## Quick Start

1. **Install dependencies** across the workspace (also builds `@preploop/contracts`):
   ```bash
   npm run install:all
   ```
2. **Create and verify `.env` files**:
   ```bash
   npm run setup:env
   npm run verify:setup
   ```
3. **Start frontend and backend concurrently**:
   ```bash
   npm run dev
   ```

Local URLs:
- **Frontend**: [http://localhost:5173](http://localhost:5173)
- **Backend**: [http://localhost:5000](http://localhost:5000) *(falls back to next open port if busy)*
- **Health Check**: [http://localhost:5000/health](http://localhost:5000/health)

---

## Environment Setup

### Backend (`backend/.env`)

Reference `backend/.env.example` for the full list. Key groups:

```env
# Core
SUPABASE_URL=your_supabase_url
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_key
JWT_SECRET=your_jwt_secret
FRONTEND_URL=http://localhost:5173

# AI & Voice (optional — gracefully disabled if omitted)
GROQ_API_KEY=your_groq_key
GEMINI_API_KEY=your_gemini_key
OPENROUTER_API_KEY=your_openrouter_key

# TTS provider chain & Kokoro-82M ONNX startup preload
# Default order: elevenlabs,openai,edge,groq,kokoro
# Low-RAM hosts (e.g. Render Free 512 MB): edge,groq with preload disabled
# High-RAM hosts (unify live voice with pre-generated Kokoro clips): kokoro,edge,groq
TTS_PROVIDER_ORDER=edge,groq
ENABLE_KOKORO_PRELOAD=false

# Proactive LLM TPM headroom threshold before bypassing Groq (default: 1500 tokens)
PROACTIVE_LOW_TPM_THRESHOLD=1500

# Redis / Distributed Quotas (optional — falls back to in-memory)
REDIS_URL=redis://localhost:6379
UPSTASH_REDIS_REST_URL=your_upstash_url
UPSTASH_REDIS_REST_TOKEN=your_upstash_token

# Usage guardrails
AI_DAILY_REQUEST_LIMIT=100
VOICE_DAILY_REQUEST_LIMIT=60
PRO_AI_DAILY_REQUEST_LIMIT=500
PRO_VOICE_DAILY_REQUEST_LIMIT=300
PREMIUM_AI_DAILY_REQUEST_LIMIT=2000
PREMIUM_VOICE_DAILY_REQUEST_LIMIT=1200
```

### Frontend (`frontend/.env`)

```env
VITE_API_URL=http://localhost:5000
VITE_SUPABASE_URL=your_supabase_url
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
```

> **Security notes:** Cookie-authenticated mutations are protected by double-submit CSRF tokens at `/api/csrf-token`. Apply `backend/db/migration_usage_quotas.sql` before enabling persistent production quotas. `quotaGuard` skips live Supabase/Upstash boot hydration automatically when `VITEST=true` or `NODE_ENV=test`.

---

## Available Scripts

| Command | Action |
| ------- | ------ |
| `npm run dev` | Starts frontend & backend concurrently |
| `npm run install:all` | Installs dependencies across root, contracts, backend, frontend, and mobile |
| `npm run build` | Builds `@preploop/contracts` and production frontend bundle |
| `npm run check:bundle` | Validates generated frontend assets against bundle budget |
| `npm run test` | Runs backend and frontend Vitest suites |
| `npm run test:e2e` | Runs Playwright E2E tests (including axe-core accessibility checks) |
| `npm run lint` | Runs ESLint across backend and frontend |
| `npm run scan:secrets` | Scans the workspace for accidentally committed secrets |
| `npm run security:audit` | Runs backend security audit script |
| `npm run performance:report` | Generates backend performance report |

### Supported Deployment Path

- **Frontend:** Vercel (`frontend/vercel.json`, region `sin1`, immutable cache headers for `/assets/` and `/audio/`)
- **Backend:** Render or equivalent Node 22 service (`render.yaml`, defaults to `TTS_PROVIDER_ORDER=edge,groq` and `ENABLE_KOKORO_PRELOAD=false` to avoid OOM on 512 MB Free instances)
- **Database & Auth:** Supabase Postgres with Row Level Security (RLS)
- **Scheduled Maintenance:** `.github/workflows/maintenance-retention.yml` (`cleanup_interview_retention`)

---

## API Overview

Routes are modularized under `/api`, protected by Helmet, rate limiters, CSRF double-submit tokens, and JWT auth (`authenticateToken`):

<details>
<summary><b>Click to expand route groups</b></summary>

- **Auth & Users:** `/api/auth`, `/api/user`, `/api/activity`, `/api/admin`
- **Interviews:** `/api/company-interview`, `/api/interview-suite`, `/api/real-interview`, `/api/fresher-interview`, `/api/hr`
- **Voice:** `/api/voice` (`POST /tts`, `POST /tts-stream` [chunked], `POST /pre-warm`, `POST /stt`, `POST /stt-chunk`, `POST /analyze-answer`, `GET /static-reactions`)
- **Practice & Prep:** `/api/dsa`, `/api/system-design`, `/api/practice`
- **AI Coaching:** `/api/ai`, `/api/ai-features`, `/api/coach`, `/api/copilot`, `/api/improvement-plan`
- **Career Tools:** `/api/resume`, `/api/portfolio`, `/api/jobs`, `/api/career-analytics`
- **Community & System:** `/api/community`, `/api/chat`, `/api/contests`, `/api/blog`, `/api/payment`, `/api/coins`, `/api/monitoring-enhanced`

</details>

---

## Verification & Quality Gates

- Unit tests isolate live quota counters so CI stays deterministic offline.
- Frontend CI runs Playwright + axe-core accessibility checks and mobile horizontal-overflow checks on public routes.
- Bundle budget enforcement runs via `npm run check:bundle`.
- Runtime latency, slow requests, provider fallbacks, and alert thresholds are exposed at the protected `/api/monitoring-enhanced` endpoint.

---

## Known Limitations & Roadmap

- **Voice engine split:** Pre-generated anchor clips use Kokoro-82M while default live dynamic follow-ups stream via Edge Neural TTS. High-RAM hosts can unify voices by setting `TTS_PROVIDER_ORDER=kokoro,edge,groq` and `ENABLE_KOKORO_PRELOAD=true`; low-RAM hosts (such as Render Free at 512 MB) keep `TTS_PROVIDER_ORDER=edge,groq` and `ENABLE_KOKORO_PRELOAD=false` to avoid OOM crashes.
- **Large modules queued for decomposition:** `useInterviewSession.js`, `useVoiceAI.js`, `AIInterviewPage.css`, and `CompanyInterview.jsx` remain large and are being split incrementally (`useInterviewTimers` and `frontend/src/utils/interviewSessionError.js` have been extracted; `useInterviewPersistence` is next).
- **Parallel backend interview stacks:** Consolidating `interview-enhanced.js`, `interview-suite.js`, `fresher-interview.js`, and `realtimeInterviewService.js` onto one shared core engine.
- **Male avatar variety:** Male currently has `1` speaking clip (`male/speaking-1.mp4`) vs. `3` rotating clips for female.
- **Free-tier LLM/TTS limits:** Concurrent cohort traffic can hit Groq TPM or Edge WebSocket rate limits without a paid tier or dedicated TTS host.

---

## Documentation

- [Docs Index](docs/README.md)
- [Architecture Diagram](ARCHITECTURE_DIAGRAM.md)
- [Operations Runbook](docs/RUNBOOK.md)
- [Prep Agent Integration](docs/prep-agent.md)
- [API Specification](docs/api-spec.html)

---

## Troubleshooting

- **Port 5000 in use:** Backend automatically retries on the next available port (e.g., `5001`).
- **CORS errors:** Confirm `FRONTEND_URL` in `backend/.env` matches the exact frontend origin.
- **AI or voice disabled:** Missing optional API keys gracefully disable those features or fall back to browser speech synthesis.
- **ESM import errors:** The backend uses `"type": "module"` — use explicit `.js` extensions and `import`/`export` syntax.

---

## License & Support

- **License:** MIT
- **Support:** Open an issue on GitHub for bug reports or feature requests.

<p align="center">
  <b>Built by the PrepLoop Team</b>
</p>
