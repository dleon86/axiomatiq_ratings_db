# Product Requirements Document: Axiomatiq Ratings DB

## Overview

**Product Name:** Axiomatiq Ratings DB
**Type:** Personal affiliate product management tool
**Owner:** Single user (Danny)
**Last Updated:** 2026-01-29

### Vision

A personal command center for managing multi-niche affiliate product databases with AI-assisted research and rating generation. The system automates the tedious work of product research, rating calculation, and content creation while maintaining quality through human oversight.

### Problem Statement

Managing affiliate product content requires:
1. Researching products across multiple sources
2. Creating consistent, defensible ratings
3. Keeping prices and availability current
4. Generating social media content to drive traffic
5. Scaling across multiple product niches

Doing this manually is time-consuming and inconsistent. AI can automate research and draft ratings, but needs human validation to maintain quality and trust.

---

## Goals & Success Metrics

### Primary Goals

| Goal | Metric | Target |
|------|--------|--------|
| Reduce time per product entry | Minutes from research to published rating | < 5 min (vs 30+ min manual) |
| Maintain rating quality | Manual override rate on AI suggestions | < 20% |
| Minimize operational cost | Monthly AI/API spend | < $20/month |
| Drive traffic via social | Social posts generated per product | 1-3 per product |

### Non-Goals (For Now)

- Multi-tenant SaaS product
- Public API for third parties
- Mobile app
- Real-time price tracking (daily cron is sufficient)

---

## User Persona

### Danny (Owner/Operator)

**Role:** Solo affiliate marketer
**Technical Level:** Developer - can fix bugs, extend features
**Usage Pattern:** Batch work sessions (add 5-10 products at a time)
**Pain Points:**
- Product research is tedious and repetitive
- Rating consistency is hard to maintain across products
- Social media content creation is an afterthought
- Amazon PAAPI restrictions block automation

**Needs:**
- Quick product entry with minimal manual research
- AI-suggested ratings with clear reasoning
- One-click social media content generation
- Dashboard to track what needs attention

---

## Feature Requirements

### Phase 1: Foundation + Manual Workflow (COMPLETE - 91%)

| Feature | Status | Notes |
|---------|--------|-------|
| Next.js 15 App Router | Done | TypeScript, Tailwind CSS |
| Database schema | Done | Neon PostgreSQL |
| OAuth authentication | Done | Google + GitHub |
| Dashboard | Done | Product counts, stale alerts |
| Product CRUD | Done | Create, edit, delete |
| Niche management | Done | Custom rating rubrics per niche |
| Rating input UI | Done | Slider-based ratings |
| Cloudinary integration | Done | Image upload |
| Blog post management | Done | CRUD operations |
| Price refresh cron | Done | Daily at 6am UTC |
| Data migration | Done | 27 cheese products |
| Amazon PAAPI | **Blocked** | Need 3 sales for eligibility |

### Phase 2: AI-Powered Ratings (IN PROGRESS - 75%)

#### 2.1 Product Research Pipeline

**Goal:** Given a product name/ASIN, automatically gather research from trusted sources.

| Feature | Priority | Status | Description |
|---------|----------|--------|-------------|
| Web search integration | P0 | **Done** | Tavily API for web search |
| Source scraping | P1 | **Done** | Tavily extracts content automatically |
| Trusted source weighting | P1 | Pending | Prioritize known review sites |
| Research caching | P2 | Pending | Cache research to avoid repeat API calls |

**Implementation Notes:**
- Using Tavily API instead of Serper (better content extraction)
- Returns 6 search results with pre-extracted content

#### 2.2 AI Rating Generation

**Goal:** Generate rating suggestions with reasoning and confidence scores.

| Feature | Priority | Status | Description |
|---------|----------|--------|-------------|
| Rating prompt engineering | P0 | **Done** | Structured prompts for consistent output |
| Multi-source synthesis | P0 | **Done** | Combine research into coherent rating |
| Confidence scoring | P1 | **Done** | High/Medium/Low badges on ratings |
| Source citations | P1 | **Done** | Sources displayed with links |
| Human override UI | P0 | **Done** | Sliders pre-filled, user adjusts as needed |

**Model Strategy (Cost Optimization):**

| Task | Model | Est. Cost |
|------|-------|-----------|
| Research + Rating | Claude 3.5 Haiku | ~$0.003/product |

**Estimated cost per product:** ~$0.01 (Tavily + Haiku)

#### 2.3 Workflow Integration

| Feature | Priority | Status | Description |
|---------|----------|--------|-------------|
| "Research & Rate" button | P0 | **Done** | One-click to run full pipeline |
| Progress indicator | P1 | **Done** | Loading spinner during research |
| Batch processing | P2 | Pending | Queue multiple products |
| Research review screen | P1 | Pending | Review sources before rating |

### Phase 3: Social Media Content Generation (NEW)

#### 3.1 Content Templates

| Platform | Content Type | Character Limit |
|----------|--------------|-----------------|
| Twitter/X | Product highlight | 280 chars |
| Instagram | Caption + hashtags | 2,200 chars |
| Facebook | Post with link | No limit |
| Pinterest | Pin description | 500 chars |

#### 3.2 Features

| Feature | Priority | Description |
|---------|----------|-------------|
| Template system | P0 | Platform-specific templates |
| AI content generation | P0 | Generate drafts from product data |
| Hashtag suggestions | P1 | Niche-relevant hashtags |
| Image selection | P1 | Pick best product image |
| Copy to clipboard | P0 | Quick copy for manual posting |
| Scheduling integration | P3 | Buffer/Hootsuite API (future) |

**Content Generation Model:** Claude 3.5 Haiku (~$0.001/post)

#### 3.3 Social Content Workflow

1. Product is rated and published
2. Click "Generate Social Content"
3. AI generates drafts for each platform
4. Review/edit drafts
5. Copy to clipboard or schedule (future)

### Phase 4: Multi-Network + Scale (FUTURE)

| Feature | Priority | Description |
|---------|----------|-------------|
| Sweetwater affiliate | P1 | Guitar/music gear niche |
| ShareASale integration | P2 | Multiple merchant support |
| Bulk import | P1 | CSV/spreadsheet import |
| Bulk operations | P2 | Mass update/delete |
| Analytics dashboard | P2 | Track clicks, conversions |

---

## Technical Requirements

### Performance

| Metric | Target |
|--------|--------|
| Page load time | < 2s |
| AI rating generation | < 30s per product |
| Search API response | < 5s |

### Security

- OAuth-only authentication (no password storage)
- API keys stored in environment variables
- No PII beyond login email

### Data

- Daily database backups (Neon automatic)
- 30-day research cache retention
- Soft delete for products (recoverable)

### Infrastructure

| Service | Purpose | Est. Monthly Cost |
|---------|---------|-------------------|
| Vercel | Hosting + Cron | Free tier |
| Neon PostgreSQL | Database | Free tier (0.5 GB) |
| Cloudinary | Images | Free tier (25 GB) |
| Tavily | Web search | Free tier (1k searches/month) |
| Anthropic API | AI generation | ~$5-10 |
| **Total** | | **~$5-10/month** |

---

## Implementation Priorities

### Completed (Phase 2 Core)

1. ~~Serper API integration~~ → Tavily API integration ✓
2. Basic research pipeline (search → extract → summarize) ✓
3. Haiku-based rating generation ✓
4. Human review UI ✓
5. Confidence scoring ✓
6. Source citations ✓

### Next (Phase 2 Complete)

7. Research caching
8. Batch processing
9. Trusted source weighting

### Then (Phase 3)

9. Social media templates
10. AI content generation
11. Platform-specific formatting

### Later (Phase 4)

12. Additional affiliate networks
13. Bulk operations
14. Analytics

---

## Open Questions

1. **Trusted Sources:** What sites should be weighted highly for each niche?
   - Cheese: seriouseats.com, cheese.com, culture magazine
   - Need to define for future niches

2. **Rating Rubric Flexibility:** Should AI suggest rubric adjustments for new niches?

3. **Social Posting Frequency:** How often to post per product? Immediately + scheduled reposts?

4. **Amazon Workaround:** Add a non-cheese niche with cheaper products to unlock PAAPI?

---

## Future Considerations (Pinned)

### Multi-User SaaS Potential

If this becomes a product for others:
- User accounts with isolated data
- Subscription tiers (free/pro)
- Onboarding flow for API key setup
- Template marketplace for niches

Not planned for now, but architecture should not preclude it.

---

## Appendix

### Niche-Specific Configuration

#### Cheese (Current)

**Rating Rubrics:**
- flavor_intensity (1-10)
- complexity (1-10)
- creaminess (1-10)
- overall_rating (1-10)

**Trusted Sources:**
- seriouseats.com
- cheese.com
- culturecheesemag.com
- murrayscheese.com

**Social Hashtags:**
- #cheese #artisancheese #cheeseplatter #cheeselover #foodie

#### Guitars (Planned)

**Rating Rubrics:** TBD (playability, tone, build quality, value)

**Affiliate Network:** Sweetwater

**Trusted Sources:** TBD (guitarworld.com, premierguitar.com)
