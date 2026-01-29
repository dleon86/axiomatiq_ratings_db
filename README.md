# Axiomatiq Ratings DB

Multi-niche affiliate product management system for generating and managing product database entries for affiliate marketing sites.

## Project Status

### Phase 1: Foundation + Manual Workflow

| Feature | Status | Notes |
|---------|--------|-------|
| Next.js 15 App Router setup | Done | TypeScript, Tailwind CSS |
| Database schema | Done | Neon PostgreSQL - niches, products, ratings, listings |
| OAuth authentication | Done | Google + GitHub via NextAuth.js |
| Dashboard | Done | Product counts, stale price alerts |
| Product CRUD | Done | Create, edit, delete products |
| Niche management | Done | Custom rating rubrics per niche |
| Rating input UI | Done | Slider-based rating for each metric |
| Cloudinary integration | Done | Image upload working |
| Amazon PAAPI integration | **Blocked** | Account not eligible (need 3 sales first) |
| Blog post management | Done | CRUD for blog posts |
| Price refresh cron | Done | Vercel Cron configured (daily at 6am UTC) |
| Data migration | Done | 27 cheese products migrated from legacy schema |

### Blockers

#### Amazon PAAPI Access
- **Issue**: `AssociateNotEligible` - Account doesn't meet eligibility requirements
- **Cause**: Amazon requires 3 qualifying sales within 180 days of signup
- **Challenge**: Cheese products have high shipping costs, making sales difficult
- **Workarounds**:
  1. Add products from a different niche (headphones, guitars) with better shipping
  2. Manually enter product data without PAAPI lookup
  3. Wait for sales on the public TasteMongers site

### Phase 2: AI-Powered Ratings (Not Started)

| Feature | Status |
|---------|--------|
| Claude API integration | Pending |
| Serper web search | Pending |
| Trusted source research | Pending |
| Auto-generated ratings with confidence | Pending |
| Source citations | Pending |

### Phase 3: Multi-Network + Scale (Not Started)

| Feature | Status |
|---------|--------|
| Sweetwater affiliate integration | Pending |
| Additional niche management UI | Pending |
| Bulk operations | Pending |

## Quick Start

```bash
# Install dependencies
npm install

# Run database migration (creates tables, seeds cheese niche)
npm run migrate

# Start development server
npm run dev
```

## Environment Variables

See `.env.example` for required variables:
- Database: `POSTGRES_DATABASE_URL`
- Auth: `NEXTAUTH_SECRET`, `GOOGLE_CLIENT_ID/SECRET`, `GITHUB_ID/SECRET`
- Amazon: `AMAZON_ACCESS_KEY`, `AMAZON_SECRET_KEY`, `AMAZON_PARTNER_TAG`
- Cloudinary: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`

## Current Data

- **Niches**: 1 (Cheese)
- **Rating Rubrics**: 4 (flavor_intensity, complexity, creaminess, overall_rating)
- **Products**: 27 cheese products migrated from legacy database
- **Affiliate Networks**: 1 (Amazon US - PAAPI blocked)

## Development Setup (Windows)

### Claude Code Hookify Plugin Fix
The hookify plugin uses `python3` which doesn't exist on Windows. If you see hook errors like:
```
PreToolUse:Glob hook error
Python was not found; run without arguments to install from the Microsoft Store...
```

**Fix applied (2026-01-28):**
1. Disabled Windows Store Python aliases in Settings → Apps → App execution aliases
2. Updated `~/.claude/plugins/cache/claude-plugins-official/hookify/.../hooks/hooks.json` to use full path `C:\Python311\python.exe` instead of `python3`

Note: If hookify plugin updates, you may need to re-apply the hooks.json fix.

## Architecture

```
app/
├── api/           # API routes (products, niches, auth, cron)
├── dashboard/     # Main dashboard
├── products/      # Product CRUD
├── niches/        # Niche + rubric management
└── blog/          # Blog post management

lib/
├── db.ts          # Neon PostgreSQL connection + types
├── auth.ts        # NextAuth.js configuration
├── paapi.ts       # Amazon PAAPI client
└── cloudinary.ts  # Image upload

components/
├── ProductForm.tsx   # Product editor with ratings
├── RatingInput.tsx   # Rating sliders
├── AsinLookup.tsx    # ASIN search (blocked)
└── ImageUpload.tsx   # Cloudinary uploader
```
