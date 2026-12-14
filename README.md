# Axiomatiq Ratings DB

**Multi-vertical AI product research, rating, and publishing platform** powering independent consumer review storefronts from a single Neon PostgreSQL database and Cloudinary media pipeline.

Built with **Next.js 15 (App Router)**, **React 19**, **TypeScript**, **Tailwind CSS**, **Neon Serverless PostgreSQL**, **NextAuth.js**, and a unified multi-provider AI orchestration engine (Google Gemini, Anthropic Claude, and OpenRouter).

* **Admin Platform**: [axiomatiq-ratings-db.vercel.app](https://axiomatiq-ratings-db.vercel.app) *(OAuth admin-gated)*
* **Live Storefronts Powered by This Database**:
  * [TasteMongers.com](https://tastemongers.com) ([repo](https://github.com/dleon86/tastemongers_website)): Artisan Cheese
  * [EdgeMongers.com](https://edgemongers.com) ([repo](https://github.com/dleon86/edgemongers_website)): Chef's Knives

| TasteMongers (Artisan Cheese) | EdgeMongers (Chef's Knives) |
| --- | --- |
| [![TasteMongers Live Storefront](./docs/images/tastemongers-preview.png)](https://tastemongers.com) | [![EdgeMongers Live Storefront](./docs/images/edgemongers-preview.png)](https://edgemongers.com) |

---

## Architecture Overview

```mermaid
flowchart LR
  subgraph Admin["Axiomatiq Ratings DB (Next.js 15)"]
    UI["Admin Dashboard & Editors"]
    CLI["Headless CLI (scripts/cli.ts)"]
    SVC["Shared Services (lib/services/*)"]
    AI["Multi-Provider AI Engine\n(Gemini · Anthropic · OpenRouter)"]
    GUARD["Quality Guardrails\n(Brand Lock · Size Parity · Vision Check · Readiness Gate)"]
    UI --> SVC
    CLI --> SVC
    SVC --> AI
    SVC --> GUARD
  end

  subgraph External["External APIs & Storage"]
    TAV["Tavily Web Search"]
    CLD["Cloudinary CDN"]
    DB[("Neon PostgreSQL\n(Shared Multi-Niche Schema)")]
  end

  subgraph Storefronts["Public ISR Storefronts"]
    TM["TasteMongers.com\n(Cheese)"]
    EM["EdgeMongers.com\n(Chef's Knives)"]
  end

  SVC --> TAV
  GUARD --> CLD
  SVC --> DB
  DB --> TM
  DB --> EM
```

---

## Key Engineering Highlights

### 1. Multi-Provider AI Orchestration & Cost Telemetry
* **Unified AI Client (`lib/ai-provider.ts`, `lib/ai-models.ts`)**: Routes discovery, web-grounded research, and content audits across **Google Gemini Direct**, **Anthropic Direct**, and **OpenRouter** through one normalized interface with live token pricing, automatic transient 429/5xx retry backoff, and DB-synced model curation (`app_settings`).
* **Per-Run Spend Tracking (`lib/ai-runs.ts`)**: Logs model, task, input/output tokens, estimated USD cost, and latency to PostgreSQL (`ai_runs`), surfaced on `/dashboard` and via `npm run cli -- spend`. End-to-end automated product drafts average ~`$0.003` per item.

### 2. Web-Grounded Research & Anti-Hallucination Guardrails
* **Tavily Research Dossiers (`lib/tavily.ts`, `lib/research.ts`)**: Queries niche-specific `trusted_sources` and stores full source citations (domain, URL, snippet, trust badge) alongside consensus points, differing views, and per-metric confidence ratings (`high`, `medium`, `low`).
* **PAAPI-Free Amazon Discovery & Strict Matching (`lib/amazon-validator.ts`, `lib/listing-parser.ts`)**: Extracts tagged `/dp/ASIN` links, retail prices, and niche-agnostic units (`oz`, `lb`, `mm`, `in`) without requiring Amazon PAAPI. Enforces two hard validators before accepting a direct ASIN:
  * **Brand / Proper-Noun Locking**: Strips generic category terms so one brand can never accidentally attach a sibling brand's listing.
  * **Blade-Length & Size Parity**: Normalizes inches, cm, and mm and rejects size mismatches above 12% (for example, blocking a 6-inch listing on an 8-inch knife), plus rejects books, merch, and unrequested accessories.
* **SSRF-Safe, Vision-Verified Image Ingest (`lib/image-ingest.ts`, `lib/vision-verify.ts`)**: Ranks candidate images by brand match, blocks private IP/localhost redirects, runs lightweight Gemini vision verification before uploading to Cloudinary, and provides an ordered multi-select image picker in the admin UI.
* **Publish Readiness Gate (`lib/validation.ts`)**: Separates hard publish blockers (missing ratings, notes, images, or invalid scores) from soft warnings, backed by a unique `(niche_id, slug)` database constraint to prevent duplicate entries.

### 3. Shared Service Layer & Headless Automation CLI
* **Zero Duplication (`lib/services/*`)**: Core workflows (discovery, research, draft creation, listing backfill, readiness audits, and gated publishing) live in framework-agnostic services shared by both Next.js API routes and the CLI.
* **Scriptable CLI (`scripts/cli.ts`)**: Supports `--dry-run`, `--max-items`, `--max-cost` USD budget caps, `--on-conflict skip|update`, and strict `--json` stdout for CI jobs or autonomous agent workflows. Full reference in [docs/CLI_GUIDE.md](./docs/CLI_GUIDE.md).

### 4. Multi-Niche Data Model & Auth Security
* **Extensible Niche Architecture**: Adding a new product vertical requires only rows in `niches`, `rating_rubrics`, and `trusted_sources`, with no schema migrations or hardcoded vertical logic.
* **Fail-Closed Admin Auth (`lib/auth.ts`, `middleware.ts`)**: NextAuth.js OAuth (GitHub and Google) with an explicit `ADMIN_EMAIL` allowlist (fails closed if unset), server-side session checks across protected API routes, and `CRON_SECRET`-authenticated scheduled price refresh endpoints.

---

## Automated Testing

Built on Node's native `node:test` runner with zero external test framework dependencies:

```bash
# Offline unit & CLI contract suite ($0 cost, ~8s)
# Tests brand locking, blade-length parity, listing parser, dedupe, publish gate,
# reasoning-tag/code-fence stripping, and CLI flag/JSON/exit-code contracts
npm test

# Non-destructive live Neon DB & CLI smoke tests ($0 AI spend)
# Verifies models, check-ready, spend, publish --dry-run, pre-AI duplicate skip, and --max-cost 0 abort
npm run test:cli-live
```

---

## Headless CLI Quick Examples

```bash
# Inspect configured AI providers, live pricing, and task compatibility
npm run cli -- models --task research

# Dry-run a budgeted batch without writing to PostgreSQL or uploading images
npm run cli -- draft \
  --niche knives \
  --query "Japanese santoku and nakiri knives" \
  --model gemini:gemini-3.5-flash-lite \
  --max-items 5 \
  --max-cost 0.15 \
  --dry-run \
  --json

# Audit all drafts against the publish readiness gate
npm run cli -- check-ready --niche knives --status draft

# View AI spend totals (Today, 7d, 30d) and recent runs
npm run cli -- spend --limit 15
```

See [docs/CLI_GUIDE.md](./docs/CLI_GUIDE.md) for all commands (`models`, `discover`, `draft`, `research`, `check-ready`, `publish`, `backfill-listings`, `spend`) and safety flags.

---

## Repository Structure

```text
app/
├── api/                 # Protected REST routes (products, discover, research, images, listings, ai, niches, blog, cron)
├── dashboard/           # Catalog metrics, stale price alerts, and AI spend telemetry
├── products/            # Filterable catalog, draft editor, and AI Discover workflow
├── niches/              # Vertical configuration, custom rating rubrics, and trusted sources
├── blog/                # Editorial CMS for storefront blog posts
├── audit/               # Cross-niche content quality audits
└── auth/                # NextAuth sign-in and access-denied views

lib/
├── services/            # Framework-agnostic core services (products.ts, discover.ts)
├── ai-provider.ts       # Unified Google Gemini, Anthropic, and OpenRouter client + retry backoff
├── ai-models.ts         # Curated model catalog, pricing math, and compatibility flags
├── ai-preferences.ts    # DB-backed custom model curation (app_settings)
├── ai-runs.ts           # Token and USD spend telemetry (ai_runs)
├── amazon-validator.ts  # Brand locking, blade-length parity, and accessory/book filtering
├── listing-parser.ts    # Niche-agnostic retail price and weight/volume/size extraction
├── image-ingest.ts      # SSRF-safe candidate ranking and Cloudinary upload pipeline
├── vision-verify.ts     # Lightweight multimodal image verification gate
├── research.ts          # Tavily + LLM research orchestration
├── validation.ts        # Publish readiness gate, slug normalization, and duplicate matcher
├── db.ts                # Neon serverless PostgreSQL client and typed schema helpers
└── auth.ts              # NextAuth.js configuration and fail-closed admin checks

components/
├── ProductForm.tsx      # Full editor with live Publish Readiness Checklist, ratings, sources, and images
├── DiscoveryPanel.tsx   # AI discovery workspace with provider/model selector and one-click draft batching
├── ModelSelector.tsx    # Provider-grouped dropdown with pricing, tooltips, and model search modal
├── ImageGallery.tsx     # Cloudinary gallery, auto-fetch, and ordered multi-select image picker
├── ResearchPanel.tsx    # Saved verification dossier with trusted source badges and citations
└── RatingInput.tsx      # Rubric-driven scoring sliders with confidence indicators

scripts/
├── cli.ts               # Headless automation CLI
├── migrate.ts           # Idempotent PostgreSQL schema migration and niche seeding
└── upload-cheese-images.ts

tests/
├── validators.test.ts   # Unit tests for brand/size validation, parsing, dedupe, and readiness gate
├── cli-contracts.test.ts# Offline CLI argument, JSON stdout, and exit-code contract tests
└── cli-live.test.ts     # Non-destructive live database smoke tests
```

---

## Local Development Setup

```bash
# 1. Install dependencies
npm install

# 2. Copy environment template and fill in credentials
cp .env.example .env

# 3. Run idempotent database migrations
npm run migrate

# 4. Run offline verification tests
npm test

# 5. Start the development server (http://localhost:3000)
npm run dev
```

### Environment Variables

See [`.env.example`](./.env.example) for the complete list:

| Group | Variables |
| --- | --- |
| **Database** | `POSTGRES_DATABASE_URL` |
| **Authentication** | `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, `ADMIN_EMAIL`, `GITHUB_ID`, `GITHUB_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
| **AI Providers** *(configure one or more)* | `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY` |
| **Web Research** | `TAVILY_API_KEY` |
| **Media CDN** | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` |
| **Affiliate & Cron** | `AMAZON_PARTNER_TAG`, `AMAZON_PAAPI_ENABLED`, `CRON_SECRET` |

---

## Available Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Start Next.js development server |
| `npm run build` | Production build check |
| `npm run lint` | Run ESLint across the codebase |
| `npm run migrate` | Apply idempotent Neon PostgreSQL migrations |
| `npm run cli -- <cmd>` | Run the headless product research and publishing CLI |
| `npm test` | Run offline unit and CLI contract tests (`$0` cost) |
| `npm run test:cli-live` | Run non-destructive live DB CLI smoke tests (`$0` AI spend) |
