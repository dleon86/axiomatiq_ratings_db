# EdgeMongers Launch Kit - Design Document

**Date:** 2026-02-12
**Status:** Approved

## Overview

Launch EdgeMongers (kitchen knives) as the second niche in Axiomatiq. The approach is a full launch kit: AI-assisted product discovery, batch research & rating using the existing Tavily+Haiku pipeline, multi-image support, and manual affiliate link entry. Database first, public site later.

## Decisions Made

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Approach | Full Launch Kit (Approach C) | Maximum efficiency for batch onboarding |
| Discovery AI | Claude Sonnet | Better product knowledge than Haiku for suggestions |
| Rating AI | Claude Haiku (existing) | Cost-effective, already proven with cheese |
| Image storage | Cloudinary (existing) | Already integrated, just add multi-image support |
| Affiliate tag | `axiomatiq-20` (global) | Single LLC, no per-niche tag needed |
| Image scope | All niches | One image system, migrate cheese products too |
| Draft workflow | Status field on products | Simple, no separate staging table |

## Section 1: Niche Setup & Data Model

No schema changes needed for niche support. Seed new data:

### EdgeMongers Niche

| Field | Value |
|---|---|
| name | `knives` |
| slug | `knives` |
| display_name | `Kitchen Knives` |
| description_field_label | `Performance Notes` |
| pairing_field_label | `Recommended Uses` |

### Rating Rubrics (6)

| Metric Key | Display Name | Description |
|---|---|---|
| `edge_retention` | Edge Retention | How long the blade stays sharp under regular use |
| `hardness` | Hardness | HRC rating relative to knife style and steel type |
| `blade_geometry` | Blade Geometry | Thickness behind edge, grind type, and cutting feel |
| `balance_feel` | Balance & Feel | Weight distribution, handle comfort, and ergonomics |
| `fit_finish` | Fit & Finish | Handle craftsmanship, blade polish, and build quality |
| `overall_rating` | Overall Rating | Overall quality assessment considering price point |

### Trusted Sources

| Domain | Priority |
|---|---|
| reddit.com/r/chefknives | 3 |
| kitchenknifeforums.com | 3 |
| seriouseats.com | 2 |
| sharpeningsupp.com | 1 |

### AI Prompts

- **description_prompt:** "3-4 sentences covering: (1) blade construction, steel type, and heat treatment, (2) handle material and ergonomics, (3) cutting performance across different ingredients, (4) maintenance requirements and ease of sharpening. Write in an engaging style for cooking enthusiasts who appreciate craftsmanship."
- **pairing_prompt:** "2-3 sentences covering: (1) ideal cutting tasks and ingredients this knife excels at, (2) complementary knives that round out a collection alongside this one, (3) recommended cutting boards and care accessories. Be specific with named products or categories."

### Seeded Product Types

Gyuto, Santoku, Nakiri, Petty, Bread, Cleaver, Slicer, Specialty

## Section 2: Product Discovery Workflow

New feature: AI-assisted product discovery at `/products/discover`.

### Flow

1. User describes what they're looking for (e.g., "Japanese gyutos under $200")
2. Claude Sonnet suggests 5-10 specific knives with brand, model, approximate price, steel type, and summary
3. User selects which ones to keep via checkboxes
4. "Research All" kicks off the existing Tavily+Haiku pipeline per selected knife, sequentially with progress bar
5. Each product saved as draft for individual review

### New Code

| File | Purpose |
|---|---|
| `app/products/discover/page.tsx` | Discovery UI with search input, suggestion list, batch controls |
| `app/api/discover/route.ts` | POST endpoint calling Claude Sonnet for product suggestions |
| `components/DiscoveryPanel.tsx` | Suggestion cards with checkboxes + batch action bar |

### API Shape

```
POST /api/discover
Body: { query: string, nicheId: number }
Response: { suggestions: Array<{
  name: string,
  brand: string,
  model: string,
  approximate_price: string,
  steel_type: string,
  summary: string
}> }
```

### Cost

~$0.02 for Sonnet suggestion + ~$0.01 per knife researched = ~$0.10 for a batch of 8 knives.

## Section 3: Image Handling

Replace single `cloudinary_url` with multi-image support across all niches.

### New Workflow

1. Paste one or more image URLs into a text field on the product edit page
2. "Fetch & Upload" downloads each image, renames systematically, uploads to Cloudinary
3. Multiple images displayed as reorderable thumbnail strip, first image is primary

### Naming Convention

```
edgemongers/{brand}-{model}-{n}.webp
cheese/{product-name}-{n}.webp
```

### Changes

| Change | Detail |
|---|---|
| New column | `products.images` JSONB array of `{url, publicId, sort_order}` |
| Migration | Copy existing `cloudinary_url` into `images` array for all 27 cheese products |
| New API | `POST /api/images/fetch` — download URLs, rename, upload to Cloudinary |
| New component | `ImageGallery` — multi-image thumbnails + URL paste input |
| Deprecate | `cloudinary_url` column dropped after migration |

## Section 4: Affiliate Listings

Existing `product_listings` table and ProductForm listings section already support manual affiliate URL entry. Minimal changes:

| Change | Detail |
|---|---|
| Default network | Auto-select "Amazon US" when adding a listing |
| URL validation | Warning (not blocking) if affiliate URL doesn't contain `axiomatiq-20` |

No per-niche affiliate tag column needed — single tag `axiomatiq-20` across all niches.

## Section 5: Draft Status & Batch Workflow

### End-to-End Session

1. `/products/discover` — describe criteria, get suggestions, select, batch research
2. Draft products created with AI ratings, notes, and types pre-filled
3. `/products` list filtered to drafts — click through each to review, adjust, add affiliate URL, upload images, save as published

### Draft Status

| Change | Detail |
|---|---|
| New column | `products.status` VARCHAR — `'draft'` or `'published'`, default `'published'` |
| Migration | All 27 existing cheese products set to `'published'` |
| Products list | Filter tabs: All / Drafts / Published |
| Public site | Add `WHERE status = 'published'` to queries |

### Not in Scope

- No background job queue — batch research runs in browser sequentially
- No auto-save or resume mid-batch
- No scheduling or recurring discovery
- No public EdgeMongers website (database first, site later)

## New Code Summary

| Component | Type | Purpose |
|---|---|---|
| `app/products/discover/page.tsx` | Page | Discovery UI |
| `app/api/discover/route.ts` | API | Claude Sonnet product suggestions |
| `app/api/images/fetch/route.ts` | API | Download URLs, upload to Cloudinary |
| `components/DiscoveryPanel.tsx` | Component | Suggestion cards + batch controls |
| `components/ImageGallery.tsx` | Component | Multi-image thumbnails + URL paste |
| `scripts/migrate.ts` (additions) | Migration | `products.images`, `products.status`, seed EdgeMongers niche |

## Reused Without Changes

- `/api/research` endpoint
- `lib/research.ts`, `lib/tavily.ts`, `lib/anthropic.ts`
- `RatingInput.tsx`, `TypeComboBox.tsx`
- Niche management pages
- Auth, dashboard, blog
