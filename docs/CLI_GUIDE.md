# Ratings DB CLI Guide

Quick reference for `scripts/cli.ts`, the command-line interface for discovering, researching, auditing, backfilling, and publishing products in `api_db_ratings`.

Run commands from the `api_db_ratings/` directory:

```bash
npm run cli -- <command> [flags]
```

## Global Flags

| Flag | Description |
| --- | --- |
| `--json` | Emit clean, machine-readable JSON to `stdout` (zero decorative text, stray logs redirected to `stderr`). Always returns `{ ok: true|false, ... }` so scripts and agents can parse both success and error responses. |
| `--help`, `-h` | Show global help or command-specific usage (`npm run cli -- <command> --help`). |

Exit codes: `0` on success, `1` on flag validation errors, missing entities, failed runs, or blocked publish gates.

## Safety Flags

Use these flags whenever running batch or unattended jobs:

| Flag | Default | Purpose |
| --- | --- | --- |
| `--dry-run` | `false` | Preview research or listing backfill output without writing to PostgreSQL. |
| `--max-items <n>` | `5` (hard cap `25`) | Limit the number of newly researched drafts in a single `draft` batch. |
| `--max-cost <usd>` | `0.25` | Cumulative USD budget cap (includes discovery cost). Stops cleanly before starting the next item once `spentUsd >= maxCost`. |
| `--on-conflict <mode>` | `skip` | Choose `skip` to ignore products already in the database, or `update` to refresh existing entries. |
| `--no-images` | `false` | Skip automatic image discovery and Cloudinary upload. |
| `--no-vision` | `false` | Disable AI vision verification of candidate images (vision verification stays **on by default** for unattended safety). |
| `--json` | `false` | Produce strict JSON on `stdout` for reliable downstream parsing. |

## Niche Resolution

Any command accepting `--niche <slug|id>` resolves niches flexibly by:
- Numeric ID (for example `1`, `2`)
- Slug (for example `cheese`, `knives`, `bladed-tools`)
- Case-insensitive name or display name

If a niche is not found, the CLI exits with code `1` and lists all available niches in the database.

## Recommended Low-Cost Models

Check which providers have API keys configured and view live pricing with `npm run cli -- models`.

| Model ID | Best For | Pricing (In / Out per 1M) | Notes |
| --- | --- | --- | --- |
| `openrouter:anthropic/claude-haiku-5.5` | Discovery and batch drafts | `$0.10 / $0.50` | Strongest budget option on OpenRouter with 1M context and clean JSON output. |
| `gemini:gemini-3.5-flash-lite` | Discovery and fast research | `$0.30 / $2.50` | Fast Google Direct workhorse with native JSON mode and 1M context for Tavily dumps. |
| `gemini:gemini-3.8-flash` | Higher-nuance research | `$0.83 / $4.13` | Great step-up for richer tasting or performance prose at low per-item cost. |
| `anthropic:claude-sonnet-5-5` | Flagship editorial polish | `$2.00 / $10.00` | Best prose and rubric calibration when researching hero products. |

Tip: In `draft`, pass `--model` for cheap discovery and optionally `--research-model` to step up quality during per-product research:

```bash
npm run cli -- draft \
  --niche cheese \
  --query "washed-rind French alpine cheeses" \
  --model gemini:gemini-3.5-flash-lite \
  --research-model openrouter:anthropic/claude-haiku-5.5 \
  --max-items 5 \
  --max-cost 0.10
```

## Command Reference

### 1. `models`

List configured providers, curated/custom model IDs, token pricing, estimated cost per item, and task compatibility.

```bash
npm run cli -- models [--task discover|research|audit] [--json]
```

- `--task`: `discover`, `research` (default), or `audit`.

### 2. `discover`

Find candidate products for a niche, preview Amazon ASINs and parsed price/size estimates, and flag items already in the database.

```bash
npm run cli -- discover --niche <slug|id> --query "<text>" [--model <id>] [--json]
```

### 3. `draft`

End-to-end discovery plus sequential research and draft creation with item and USD budget caps.

```bash
npm run cli -- draft \
  --niche <slug|id> \
  --query "<text>" \
  [--model <id>] \
  [--research-model <id>] \
  [--max-items 5] \
  [--max-cost 0.25] \
  [--on-conflict skip|update] \
  [--no-images] \
  [--no-vision] \
  [--dry-run] \
  [--json]
```

Behavior details:
- Filters out `alreadyInDb` suggestions when `--on-conflict skip` is active.
- Caps candidate count at `--max-items` (default `5`, hard cap `25`).
- Tracks cumulative USD spend starting with the discovery call, and stops cleanly before the next item if `spentUsd >= maxCost`.
- Keeps `autoFetchImages: true` and `verifyImagesWithVision: true` by default unless `--no-images` or `--no-vision` is passed.

### 4. `research`

Research a single named product and create or update its draft (or preview with `--dry-run`).

```bash
npm run cli -- research \
  --niche <slug|id> \
  --name "<product>" \
  [--model <id>] \
  [--on-conflict skip|update] \
  [--no-images] \
  [--no-vision] \
  [--dry-run] \
  [--json]
```

### 5. `check-ready`

Audit products against the publish readiness gate and display exact missing blockers and soft warnings.

```bash
npm run cli -- check-ready [--niche <slug|id>] [--status draft|published|all] [--json]
```

- `--status`: `draft` (default), `published`, or `all`.

### 6. `publish`

Publish a single product through the readiness gate. Exits with code `1` and lists missing blockers if the product is not ready, unless `--force` is passed.

```bash
npm run cli -- publish --id <productId> [--force] [--json]
```

### 7. `backfill-listings`

Find products in a niche missing a listing, price, weight/unit, or Amazon ASIN, look up listing metadata, and fill only blank fields (or insert a new Amazon listing when a direct ASIN is found and no listing exists).

```bash
npm run cli -- backfill-listings --niche <slug|id> [--limit 10] [--dry-run] [--json]
```

- `--limit`: Max products to check (default `10`, hard cap `50`).
- Existing non-empty price, weight, unit, ASIN, and affiliate URL fields are never overwritten.

### 8. `spend`

View AI USD spend totals (Today, Last 7 days, Last 30 days), 30-day run and error counts, and recent runs.

```bash
npm run cli -- spend [--limit 15] [--json]
```

- `--limit`: Number of recent runs to include (default `15`, max `100`).

## Example Workflows

### Human Operator: Safe Batch Expansion

1. Verify configured models and current spend:
   ```bash
   npm run cli -- models --task research
   npm run cli -- spend --limit 10
   ```
2. Preview suggestions before spending research tokens:
   ```bash
   npm run cli -- discover --niche cheese --query "aged sheep milk cheeses from Spain" --model gemini:gemini-3.5-flash-lite
   ```
3. Run a dry-run batch, then create real drafts with a tight budget cap:
   ```bash
   npm run cli -- draft --niche cheese --query "aged sheep milk cheeses from Spain" --model gemini:gemini-3.5-flash-lite --max-items 3 --max-cost 0.15 --dry-run
   npm run cli -- draft --niche cheese --query "aged sheep milk cheeses from Spain" --model gemini:gemini-3.5-flash-lite --max-items 3 --max-cost 0.15
   ```
4. Backfill any missing prices or weights on new drafts:
   ```bash
   npm run cli -- backfill-listings --niche cheese --limit 10 --dry-run
   npm run cli -- backfill-listings --niche cheese --limit 10
   ```
5. Audit drafts and publish ready items:
   ```bash
   npm run cli -- check-ready --niche cheese --status draft
   npm run cli -- publish --id 101
   ```

### Autonomous Coding Agent: JSON Pipeline

Agents should always pass `--json`, explicit `--max-items`, and explicit `--max-cost` caps:

```bash
# 1. Inspect available low-cost models
npm run cli -- models --task research --json

# 2. Create up to 5 drafts capped at $0.20 with vision verification enabled
npm run cli -- draft \
  --niche knives \
  --query "Japanese santoku kitchen knives under $150" \
  --model openrouter:anthropic/claude-haiku-5.5 \
  --max-items 5 \
  --max-cost 0.20 \
  --on-conflict skip \
  --json

# 3. Backfill missing listing attributes
npm run cli -- backfill-listings --niche knives --limit 10 --json

# 4. Find drafts that pass all publish blockers
npm run cli -- check-ready --niche knives --status draft --json

# 5. Publish verified drafts (exit code 1 automatically protects against incomplete records)
npm run cli -- publish --id 204 --json

# 6. Check spend before scheduling another batch
npm run cli -- spend --limit 10 --json
```
