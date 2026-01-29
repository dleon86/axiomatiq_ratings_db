# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Axiomatiq Ratings DB - Admin dashboard for managing multi-niche affiliate products, ratings, and blog posts. Currently focused on artisanal cheese products for TasteMongers.

## Commands

```bash
npm run dev        # Start Next.js dev server (localhost:3000)
npm run build      # Build for production
npm run lint       # Run ESLint
npm run migrate    # Run database migrations (tsx scripts/migrate.ts)
```

## Tech Stack

- **Framework**: Next.js 15 with App Router, TypeScript
- **Styling**: Tailwind CSS
- **Database**: Neon PostgreSQL (serverless)
- **Auth**: NextAuth.js with Google + GitHub OAuth
- **Images**: Cloudinary
- **Deployment**: Vercel (with daily cron at 6am UTC for price refresh)

## Architecture

```
app/
├── api/           # API routes (products, niches, auth, cron)
├── dashboard/     # Main dashboard with product counts and alerts
├── products/      # Product CRUD
├── niches/        # Niche + rating rubric management
└── blog/          # Blog post management

lib/
├── db.ts          # Neon PostgreSQL connection + types
├── auth.ts        # NextAuth.js configuration
├── paapi.ts       # Amazon PAAPI client (currently blocked)
└── cloudinary.ts  # Image upload

components/
├── ProductForm.tsx   # Product editor with ratings
├── RatingInput.tsx   # Rating sliders
├── AsinLookup.tsx    # ASIN search (blocked)
└── ImageUpload.tsx   # Cloudinary uploader
```

## Database Schema

- **niches** - Product categories (e.g., Cheese)
- **products** - Individual products with metadata
- **ratings** - Product ratings per rubric metric
- **listings** - Affiliate network listings

Each niche has custom rating rubrics. Cheese uses: flavor_intensity, complexity, creaminess, overall_rating.

## Current Data

- 1 niche (Cheese)
- 4 rating rubrics
- 27 cheese products migrated from legacy database

## Known Blocker: Amazon PAAPI

Amazon Product Advertising API returns `AssociateNotEligible`. Requires 3 qualifying sales within 180 days of signup. Workarounds:
1. Add products from different niches with better shipping
2. Manually enter product data without PAAPI lookup
3. Wait for organic sales on public TasteMongers site

## Environment Variables

Required in `.env` (see `.env.example`):
- `POSTGRES_DATABASE_URL` - Neon PostgreSQL connection string
- `NEXTAUTH_SECRET` - NextAuth secret key
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` - Google OAuth
- `GITHUB_ID`, `GITHUB_SECRET` - GitHub OAuth
- `AMAZON_ACCESS_KEY`, `AMAZON_SECRET_KEY`, `AMAZON_PARTNER_TAG` - Amazon PAAPI (blocked)
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` - Image uploads
