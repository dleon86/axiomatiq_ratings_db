# AI Research & Ratings - Design Document

**Date:** 2026-01-28
**Phase:** 2.1 & 2.2 from PRD
**Status:** Approved

## Overview

Add AI-powered product research and rating generation to the admin dashboard. Given a product name, the system searches for reviews/information, synthesizes findings, and suggests ratings with confidence scores.

## Decisions Made

| Decision | Choice | Rationale |
|----------|--------|-----------|
| UI Flow | Inline panel on ProductForm | Keeps context, enables fast batch workflow |
| AI Provider | Anthropic (Claude Haiku) | Cost-effective, already in ecosystem |
| Search Provider | Tavily | Pre-processes content, user has experience |
| Confidence Display | Badges (High/Med/Low) | Focuses attention on uncertain ratings |
| Caching | None initially | Simplicity first, costs are low |

## Architecture

### New Files

```
lib/
├── tavily.ts        # Tavily API client
├── anthropic.ts     # Anthropic API client
├── research.ts      # Research pipeline orchestrator

app/api/
├── research/
│   └── route.ts     # POST endpoint to trigger research

components/
├── ResearchPanel.tsx  # Inline panel in ProductForm
```

### Environment Variables

```
TAVILY_API_KEY=xxx
ANTHROPIC_API_KEY=xxx
```

### Database

No changes needed - `research_data` column and `ResearchData` type already exist.

## Research Pipeline

### Step 1: Tavily Search

- **Query:** `"{product name}" {niche} review OR rating OR taste`
- **Results:** 5-8 with content extraction
- **Trusted sources:** Prioritize known review sites when present

### Step 2: Claude Haiku Analysis

**Input:** Product name, niche, rating rubrics, Tavily content

**Output:**
```json
{
  "ratings": {
    "flavor_intensity": { "score": 7, "confidence": "high" },
    "complexity": { "score": 8, "confidence": "medium" }
  },
  "summary": "2-3 sentence research summary",
  "tasting_notes": "Generated tasting notes",
  "pairing_suggestions": "Generated pairings"
}
```

**Confidence Logic:**
- **High:** 3+ sources agree, clear consensus
- **Medium:** 1-2 sources, or mixed opinions
- **Low:** No direct sources, AI extrapolating

## UI Flow

1. User clicks "Research & Rate" button on ProductForm
2. ResearchPanel appears showing progress
3. On completion:
   - Summary displayed
   - Rating sliders pre-filled with AI suggestions
   - Confidence badges shown next to each rating
   - Tasting notes and pairings pre-filled
4. User reviews, adjusts as needed, saves normally

## Cost Estimate

- Tavily: ~$0.006/search (free tier: 1k/month)
- Claude Haiku: ~$0.003/product
- **Total:** ~$0.01/product

## Future Enhancements (Not in scope)

- Research caching (30 days)
- Batch processing queue
- Source citations with expandable quotes
- Confidence threshold alerts
