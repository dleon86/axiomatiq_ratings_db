# EdgeMongers Launch Kit Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add kitchen knives as a second niche (EdgeMongers) with AI-assisted product discovery, batch research & rating, multi-image support, and draft/published workflow.

**Architecture:** Extend the existing Axiomatiq admin dashboard. New DB columns (`products.status`, `products.images`) added via migration. New discovery page (`/products/discover`) calls Claude Sonnet for product suggestions, then feeds selected products through the existing Tavily+Haiku research pipeline. Multi-image support replaces the single `cloudinary_url` field across all niches.

**Tech Stack:** Next.js 15, Neon PostgreSQL, Anthropic API (Sonnet + Haiku), Tavily, Cloudinary, TypeScript

---

## Task 1: Database Migration — Add `status` and `images` columns

**Files:**
- Modify: `scripts/migrate.ts` (add new migration functions at end)
- Modify: `lib/db.ts` (update `Product` interface)

**Step 1: Add migration functions to `scripts/migrate.ts`**

Add two new functions before `main()`:

```typescript
async function addProductStatusColumn() {
  console.log("\nAdding product status column...");

  const columnCheck = await sql`
    SELECT column_name FROM information_schema.columns
    WHERE table_name = 'products' AND column_name = 'status'
  `;

  if (columnCheck.length > 0) {
    console.log("Status column already exists, skipping");
    return;
  }

  await sql`
    ALTER TABLE products
    ADD COLUMN status VARCHAR(20) DEFAULT 'published'
  `;
  console.log("Added status column to products table");

  // Set all existing products to published
  await sql`UPDATE products SET status = 'published' WHERE status IS NULL`;
  console.log("Set all existing products to published");
}

async function addProductImagesColumn() {
  console.log("\nAdding product images column...");

  const columnCheck = await sql`
    SELECT column_name FROM information_schema.columns
    WHERE table_name = 'products' AND column_name = 'images'
  `;

  if (columnCheck.length > 0) {
    console.log("Images column already exists, skipping");
    return;
  }

  await sql`
    ALTER TABLE products
    ADD COLUMN images JSONB DEFAULT '[]'
  `;
  console.log("Added images column to products table");

  // Migrate existing cloudinary_url values into images array
  await sql`
    UPDATE products
    SET images = CASE
      WHEN cloudinary_url IS NOT NULL AND cloudinary_url != ''
      THEN jsonb_build_array(jsonb_build_object(
        'url', cloudinary_url,
        'publicId', '',
        'sort_order', 0
      ))
      ELSE '[]'::jsonb
    END
    WHERE images = '[]'::jsonb OR images IS NULL
  `;
  console.log("Migrated existing cloudinary_url values into images array");
}
```

Add calls in `main()`:

```typescript
async function main() {
  try {
    await createSchema();
    await seedInitialData();
    await migrateExistingData();
    await addNichePromptColumns();
    await migrateTypeToArray();
    await addProductStatusColumn();    // NEW
    await addProductImagesColumn();     // NEW
    console.log("\n=== Migration completed successfully! ===");
    process.exit(0);
  } catch (error) {
    console.error("Migration failed:", error);
    process.exit(1);
  }
}
```

**Step 2: Update `Product` interface in `lib/db.ts`**

```typescript
export interface ProductImage {
  url: string;
  publicId: string;
  sort_order: number;
}

export interface Product {
  id: number;
  niche_id: number;
  name: string;
  type: string[];
  origin: string | null;
  ratings: Record<string, number> | null;
  research_data: ResearchData | null;
  tasting_notes: string | null;
  pairing_suggestions: string | null;
  cloudinary_url: string | null;
  images: ProductImage[];
  status: "draft" | "published";
  created_at: Date;
  updated_at: Date;
}
```

**Step 3: Run migration**

Run: `npm run migrate`
Expected: "Added status column", "Added images column", "Migrated existing cloudinary_url values"

**Step 4: Verify in browser**

Go to http://localhost:3000/products — existing products should still display correctly.

**Step 5: Commit**

```bash
git add scripts/migrate.ts lib/db.ts
git commit -m "feat: add status and images columns to products table"
```

---

## Task 2: Seed EdgeMongers Niche

**Files:**
- Modify: `scripts/migrate.ts` (add seed function)

**Step 1: Add seed function to `scripts/migrate.ts`**

Add before `main()`:

```typescript
async function seedEdgeMongersNiche() {
  console.log("\nSeeding EdgeMongers niche...");

  const existing = await sql`SELECT id FROM niches WHERE slug = 'knives' LIMIT 1`;
  if (existing.length > 0) {
    console.log("Knives niche already exists, skipping");
    return;
  }

  const nicheResult = await sql`
    INSERT INTO niches (name, slug, display_name, description_prompt, description_field_label, pairing_prompt, pairing_field_label)
    VALUES (
      'knives',
      'knives',
      'Kitchen Knives',
      '3-4 sentences covering: (1) blade construction, steel type, and heat treatment, (2) handle material and ergonomics, (3) cutting performance across different ingredients, (4) maintenance requirements and ease of sharpening. Write in an engaging style for cooking enthusiasts who appreciate craftsmanship.',
      'Performance Notes',
      '2-3 sentences covering: (1) ideal cutting tasks and ingredients this knife excels at, (2) complementary knives that round out a collection alongside this one, (3) recommended cutting boards and care accessories. Be specific with named products or categories.',
      'Recommended Uses'
    )
    RETURNING id
  `;
  const knivesNicheId = nicheResult[0].id;
  console.log("Created knives niche");

  // Rating rubrics
  const rubrics = [
    { key: "edge_retention", name: "Edge Retention", desc: "How long the blade stays sharp under regular use" },
    { key: "hardness", name: "Hardness", desc: "HRC rating relative to knife style and steel type" },
    { key: "blade_geometry", name: "Blade Geometry", desc: "Thickness behind edge, grind type, and cutting feel" },
    { key: "balance_feel", name: "Balance & Feel", desc: "Weight distribution, handle comfort, and ergonomics" },
    { key: "fit_finish", name: "Fit & Finish", desc: "Handle craftsmanship, blade polish, and build quality" },
    { key: "overall_rating", name: "Overall Rating", desc: "Overall quality assessment considering price point" },
  ];

  for (let i = 0; i < rubrics.length; i++) {
    await sql`
      INSERT INTO rating_rubrics (niche_id, metric_key, display_name, description, min_value, max_value, sort_order)
      VALUES (${knivesNicheId}, ${rubrics[i].key}, ${rubrics[i].name}, ${rubrics[i].desc}, 1, 10, ${i})
    `;
  }
  console.log("Created knife rating rubrics");

  // Trusted sources
  const sources = [
    { domain: "reddit.com/r/chefknives", priority: 3 },
    { domain: "kitchenknifeforums.com", priority: 3 },
    { domain: "seriouseats.com", priority: 2 },
    { domain: "sharpeningsupp.com", priority: 1 },
  ];
  for (const source of sources) {
    await sql`
      INSERT INTO trusted_sources (niche_id, domain, priority)
      VALUES (${knivesNicheId}, ${source.domain}, ${source.priority})
    `;
  }
  console.log("Created knife trusted sources");
}
```

Add `await seedEdgeMongersNiche();` in `main()` after `addProductImagesColumn()`.

**Step 2: Run migration**

Run: `npm run migrate`
Expected: "Created knives niche", "Created knife rating rubrics", "Created knife trusted sources"

**Step 3: Verify in browser**

Go to http://localhost:3000/niches — should see "Kitchen Knives" alongside "Artisan Cheeses".
Go to http://localhost:3000/products — niche filter should show "Kitchen Knives" pill.

**Step 4: Commit**

```bash
git add scripts/migrate.ts
git commit -m "feat: seed EdgeMongers knives niche with rubrics and trusted sources"
```

---

## Task 3: Update Products List — Status Filter Tabs

**Files:**
- Modify: `app/products/page.tsx`

**Step 1: Add status filter parameter and query logic**

Update the `getProducts` function to accept and filter by status:

```typescript
async function getProducts(nicheId?: string, status?: string): Promise<ProductWithNiche[]> {
  const statusFilter = status === "draft" || status === "published" ? status : null;

  if (nicheId && statusFilter) {
    const result = await sql`
      SELECT p.id, p.name, p.type, p.origin, p.status, n.name as niche_name, p.cloudinary_url, p.created_at
      FROM products p
      JOIN niches n ON p.niche_id = n.id
      WHERE p.niche_id = ${parseInt(nicheId)} AND p.status = ${statusFilter}
      ORDER BY p.name
    `;
    return result as ProductWithNiche[];
  }
  if (nicheId) {
    const result = await sql`
      SELECT p.id, p.name, p.type, p.origin, p.status, n.name as niche_name, p.cloudinary_url, p.created_at
      FROM products p
      JOIN niches n ON p.niche_id = n.id
      WHERE p.niche_id = ${parseInt(nicheId)}
      ORDER BY p.name
    `;
    return result as ProductWithNiche[];
  }
  if (statusFilter) {
    const result = await sql`
      SELECT p.id, p.name, p.type, p.origin, p.status, n.name as niche_name, p.cloudinary_url, p.created_at
      FROM products p
      JOIN niches n ON p.niche_id = n.id
      WHERE p.status = ${statusFilter}
      ORDER BY p.name
    `;
    return result as ProductWithNiche[];
  }
  const result = await sql`
    SELECT p.id, p.name, p.type, p.origin, p.status, n.name as niche_name, p.cloudinary_url, p.created_at
    FROM products p
    JOIN niches n ON p.niche_id = n.id
    ORDER BY p.name
  `;
  return result as ProductWithNiche[];
}
```

Update `ProductWithNiche` to include `status`:

```typescript
interface ProductWithNiche {
  id: number;
  name: string;
  type: string | null;
  origin: string | null;
  status: string;
  niche_name: string;
  cloudinary_url: string | null;
  created_at: Date;
}
```

Update `searchParams` type and the page component to read `status`:

```typescript
export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ niche?: string; status?: string }>;
}) {
  // ...
  const params = await searchParams;
  const [products, niches] = await Promise.all([
    getProducts(params.niche, params.status),
    getNiches(),
  ]);
```

**Step 2: Add status filter tabs in the JSX**

Add after the niche filter `<div>` and before the products list:

```tsx
{/* Status Filter */}
<div className="flex gap-2">
  {[
    { label: "All", value: undefined },
    { label: "Published", value: "published" },
    { label: "Drafts", value: "draft" },
  ].map((tab) => {
    const href = new URLSearchParams();
    if (params.niche) href.set("niche", params.niche);
    if (tab.value) href.set("status", tab.value);
    const hrefStr = href.toString() ? `/products?${href.toString()}` : "/products";
    const isActive = params.status === tab.value || (!params.status && !tab.value);

    return (
      <Link
        key={tab.label}
        href={hrefStr}
        className={`px-3 py-1 rounded text-sm font-medium transition-colors ${
          isActive
            ? "bg-gray-900 dark:bg-white text-white dark:text-gray-900"
            : "bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700"
        }`}
      >
        {tab.label}
      </Link>
    );
  })}
</div>
```

**Step 3: Add draft badge to product cards**

In the product card, after the niche badge, add:

```tsx
{product.status === "draft" && (
  <span className="ml-2 px-2 py-0.5 bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-400 rounded text-xs">
    Draft
  </span>
)}
```

**Step 4: Verify in browser**

Go to http://localhost:3000/products — should see All / Published / Drafts tabs. All 27 cheese products show as "Published". Drafts tab shows empty state.

**Step 5: Commit**

```bash
git add app/products/page.tsx
git commit -m "feat: add status filter tabs to products list"
```

---

## Task 4: Update Product API — Support `status` and `images` fields

**Files:**
- Modify: `app/api/products/route.ts` (POST — accept status + images)
- Modify: `app/api/products/[id]/route.ts` (PUT — accept status + images)
- Modify: `components/ProductForm.tsx` (add status to form state + submit)

**Step 1: Update POST in `app/api/products/route.ts`**

In the POST handler, add `status` and `images` to the destructured body:

```typescript
const {
  niche_id, name, type, origin, ratings,
  tasting_notes, pairing_suggestions, cloudinary_url,
  images, status, listings,
} = body;
```

Update the INSERT query:

```sql
INSERT INTO products (niche_id, name, type, origin, ratings, tasting_notes, pairing_suggestions, cloudinary_url, images, status)
VALUES (
  ${niche_id}, ${name}, ${JSON.stringify(type || [])}, ${origin || null},
  ${JSON.stringify(ratings || {})}, ${tasting_notes || null}, ${pairing_suggestions || null},
  ${cloudinary_url || null}, ${JSON.stringify(images || [])}, ${status || 'published'}
)
RETURNING id
```

**Step 2: Update PUT in `app/api/products/[id]/route.ts`**

Same pattern — accept `images` and `status` from body, include in UPDATE query.

**Step 3: Update ProductForm to include status in submit**

In `ProductForm.tsx`, add `status` to formData state:

```typescript
const [formData, setFormData] = useState({
  // ... existing fields ...
  status: product?.status || "published",
});
```

No UI control needed yet — status is set programmatically by the discovery workflow (as "draft") and toggled to "published" on save. The form defaults to "published" for manual product creation.

**Step 4: Verify**

Create a new product manually at http://localhost:3000/products/new — should save as "published" by default. Verify it shows up under Published tab.

**Step 5: Commit**

```bash
git add app/api/products/route.ts app/api/products/[id]/route.ts components/ProductForm.tsx
git commit -m "feat: support status and images fields in product API"
```

---

## Task 5: Multi-Image Gallery Component

**Files:**
- Create: `components/ImageGallery.tsx`
- Modify: `components/ProductForm.tsx` (replace `ImageUpload` with `ImageGallery`)

**Step 1: Create `components/ImageGallery.tsx`**

```typescript
"use client";

import { useState } from "react";
import Image from "next/image";

export interface ProductImage {
  url: string;
  publicId: string;
  sort_order: number;
}

interface ImageGalleryProps {
  images: ProductImage[];
  onImagesChange: (images: ProductImage[]) => void;
  disabled?: boolean;
}

export function ImageGallery({ images, onImagesChange, disabled }: ImageGalleryProps) {
  const [urlInput, setUrlInput] = useState("");
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFetchUrls = async () => {
    const urls = urlInput.split("\n").map(u => u.trim()).filter(Boolean);
    if (urls.length === 0) return;

    setFetching(true);
    setError(null);

    try {
      const response = await fetch("/api/images/fetch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ urls }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to fetch images");
      }

      const { results } = await response.json();
      const newImages: ProductImage[] = results.map(
        (r: { url: string; publicId: string }, i: number) => ({
          url: r.url,
          publicId: r.publicId,
          sort_order: images.length + i,
        })
      );

      onImagesChange([...images, ...newImages]);
      setUrlInput("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fetch failed");
    } finally {
      setFetching(false);
    }
  };

  const removeImage = (index: number) => {
    const updated = images.filter((_, i) => i !== index)
      .map((img, i) => ({ ...img, sort_order: i }));
    onImagesChange(updated);
  };

  const moveImage = (index: number, direction: -1 | 1) => {
    const newIndex = index + direction;
    if (newIndex < 0 || newIndex >= images.length) return;
    const updated = [...images];
    [updated[index], updated[newIndex]] = [updated[newIndex], updated[index]];
    onImagesChange(updated.map((img, i) => ({ ...img, sort_order: i })));
  };

  return (
    <div className="space-y-4">
      {/* Thumbnail strip */}
      {images.length > 0 && (
        <div className="flex flex-wrap gap-3">
          {images.map((img, index) => (
            <div key={img.publicId || index} className="relative group">
              <div className="relative w-24 h-24 bg-gray-100 dark:bg-gray-700 rounded-lg overflow-hidden">
                <Image src={img.url} alt={`Image ${index + 1}`} fill className="object-cover" />
                {index === 0 && (
                  <span className="absolute top-1 left-1 bg-blue-600 text-white text-xs px-1 rounded">
                    Primary
                  </span>
                )}
              </div>
              <div className="absolute -top-2 -right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                {index > 0 && (
                  <button type="button" onClick={() => moveImage(index, -1)}
                    className="w-5 h-5 bg-gray-800 text-white rounded-full text-xs flex items-center justify-center">
                    &larr;
                  </button>
                )}
                {index < images.length - 1 && (
                  <button type="button" onClick={() => moveImage(index, 1)}
                    className="w-5 h-5 bg-gray-800 text-white rounded-full text-xs flex items-center justify-center">
                    &rarr;
                  </button>
                )}
                <button type="button" onClick={() => removeImage(index)}
                  className="w-5 h-5 bg-red-600 text-white rounded-full text-xs flex items-center justify-center">
                  &times;
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* URL paste input */}
      <div>
        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Paste Image URLs (one per line)
        </label>
        <textarea
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          rows={3}
          placeholder="https://example.com/image1.jpg&#10;https://example.com/image2.jpg"
          disabled={disabled || fetching}
          className="w-full"
        />
        <div className="flex items-center gap-3 mt-2">
          <button
            type="button"
            onClick={handleFetchUrls}
            disabled={disabled || fetching || !urlInput.trim()}
            className="btn btn-secondary text-sm"
          >
            {fetching ? "Fetching..." : "Fetch & Upload"}
          </button>
          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        </div>
      </div>
    </div>
  );
}
```

**Step 2: Update ProductForm to use ImageGallery**

In `ProductForm.tsx`:
- Import `ImageGallery` and `ProductImage` instead of `ImageUpload`
- Add `images` to formData state: `images: product?.images || []`
- Replace the `<ImageUpload>` section with `<ImageGallery>`
- Keep `cloudinary_url` in submit for backward compatibility (set to first image URL)

```tsx
{/* Image */}
<div className="card">
  <h2 className="text-lg font-semibold mb-4">Product Images</h2>
  <ImageGallery
    images={formData.images}
    onImagesChange={(images) => setFormData(prev => ({
      ...prev,
      images,
      cloudinary_url: images[0]?.url || "",
    }))}
    disabled={loading}
  />
</div>
```

**Step 3: Verify**

Go to http://localhost:3000/products/1 (edit an existing cheese product) — should see existing image in the gallery thumbnail strip. URL paste field should be visible below.

**Step 4: Commit**

```bash
git add components/ImageGallery.tsx components/ProductForm.tsx
git commit -m "feat: add multi-image gallery component to product form"
```

---

## Task 6: Image Fetch API Endpoint

**Files:**
- Create: `app/api/images/fetch/route.ts`

**Step 1: Create the endpoint**

```typescript
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { uploadImage } from "@/lib/cloudinary";

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { urls, folder, namePrefix } = await request.json();

    if (!urls || !Array.isArray(urls) || urls.length === 0) {
      return NextResponse.json({ error: "urls array is required" }, { status: 400 });
    }

    if (urls.length > 10) {
      return NextResponse.json({ error: "Maximum 10 images per request" }, { status: 400 });
    }

    const results = [];
    const errors = [];

    for (let i = 0; i < urls.length; i++) {
      try {
        const url = urls[i].trim();
        if (!url.startsWith("http")) {
          errors.push({ url, error: "Invalid URL" });
          continue;
        }

        // Download the image
        const imageResponse = await fetch(url);
        if (!imageResponse.ok) {
          errors.push({ url, error: `HTTP ${imageResponse.status}` });
          continue;
        }

        const buffer = Buffer.from(await imageResponse.arrayBuffer());

        // Build public ID
        const publicId = namePrefix
          ? `${namePrefix}-${i + 1}`
          : undefined;

        const result = await uploadImage(buffer, {
          folder: folder || "axiomatiq-products",
          publicId,
        });

        results.push({
          url: result.url,
          publicId: result.publicId,
          width: result.width,
          height: result.height,
        });
      } catch (err) {
        errors.push({
          url: urls[i],
          error: err instanceof Error ? err.message : "Unknown error",
        });
      }
    }

    return NextResponse.json({ results, errors });
  } catch (error) {
    console.error("Image fetch error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to fetch images" },
      { status: 500 }
    );
  }
}
```

**Step 2: Verify**

Test by editing a product, pasting an image URL, clicking "Fetch & Upload". Image should appear as a thumbnail in the gallery.

**Step 3: Commit**

```bash
git add app/api/images/fetch/route.ts
git commit -m "feat: add image fetch API for downloading and uploading URLs to Cloudinary"
```

---

## Task 7: Product Discovery API Endpoint

**Files:**
- Create: `app/api/discover/route.ts`

**Step 1: Create the endpoint**

```typescript
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { query, nicheId } = await request.json();

    if (!query || !nicheId) {
      return NextResponse.json(
        { error: "query and nicheId are required" },
        { status: 400 }
      );
    }

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new Error("ANTHROPIC_API_KEY is required");
    }

    // Get niche info for context
    const niches = await sql`
      SELECT name, display_name FROM niches WHERE id = ${nicheId} LIMIT 1
    `;
    if (niches.length === 0) {
      return NextResponse.json({ error: "Niche not found" }, { status: 404 });
    }
    const niche = niches[0];

    const prompt = `You are a product research assistant for a ${niche.display_name || niche.name} review website. The user is looking for: "${query}"

Suggest 5-10 specific, real products that match this criteria. For each product, provide:
- name: Full product name (brand + model)
- brand: Brand/manufacturer name
- model: Model name
- approximate_price: Price range as a string (e.g., "$150-180")
- steel_type: Primary steel or material (for knives) or key material attribute
- summary: One sentence describing why this product is notable

Focus on well-reviewed, currently purchasable products. Include a mix of price points when the query allows it. Do not make up products — only suggest real ones you are confident exist.

Return ONLY valid JSON (no markdown, no explanation):
{
  "suggestions": [
    {
      "name": "Brand Model",
      "brand": "Brand",
      "model": "Model",
      "approximate_price": "$XX-XX",
      "steel_type": "Steel Type",
      "summary": "One sentence summary"
    }
  ]
}`;

    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-5-20250929",
        max_tokens: 2048,
        messages: [{ role: "user", content: prompt }],
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Anthropic API error: ${error}`);
    }

    const data = await response.json();
    const content = data.content[0]?.text;

    if (!content) {
      throw new Error("No content in Anthropic response");
    }

    const parsed = JSON.parse(content);
    return NextResponse.json(parsed);
  } catch (error) {
    console.error("Discovery error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Discovery failed" },
      { status: 500 }
    );
  }
}
```

**Step 2: Verify**

Test with curl or browser devtools:
```
POST /api/discover
Body: { "query": "best Japanese gyutos under $200", "nicheId": <knives_niche_id> }
```
Expected: JSON with 5-10 knife suggestions.

**Step 3: Commit**

```bash
git add app/api/discover/route.ts
git commit -m "feat: add product discovery API using Claude Sonnet"
```

---

## Task 8: Discovery Page UI

**Files:**
- Create: `app/products/discover/page.tsx`
- Create: `components/DiscoveryPanel.tsx`

**Step 1: Create `components/DiscoveryPanel.tsx`**

This component handles:
- Search input + submit button
- Suggestion cards with checkboxes
- Select All toggle
- "Research All" button with progress

```typescript
"use client";

import { useState } from "react";

interface Suggestion {
  name: string;
  brand: string;
  model: string;
  approximate_price: string;
  steel_type: string;
  summary: string;
  selected: boolean;
}

interface ResearchProgress {
  current: number;
  total: number;
  currentName: string;
}

interface DiscoveryPanelProps {
  nicheId: number;
  onBatchComplete: (results: Array<{ name: string; researchResult: unknown }>) => void;
}

export function DiscoveryPanel({ nicheId, onBatchComplete }: DiscoveryPanelProps) {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [discovering, setDiscovering] = useState(false);
  const [researching, setResearching] = useState(false);
  const [progress, setProgress] = useState<ResearchProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleDiscover = async () => {
    if (!query.trim()) return;
    setDiscovering(true);
    setError(null);
    setSuggestions([]);

    try {
      const response = await fetch("/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, nicheId }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Discovery failed");
      }

      const data = await response.json();
      setSuggestions(
        data.suggestions.map((s: Omit<Suggestion, "selected">) => ({ ...s, selected: true }))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Discovery failed");
    } finally {
      setDiscovering(false);
    }
  };

  const toggleSelection = (index: number) => {
    setSuggestions(prev =>
      prev.map((s, i) => i === index ? { ...s, selected: !s.selected } : s)
    );
  };

  const toggleAll = () => {
    const allSelected = suggestions.every(s => s.selected);
    setSuggestions(prev => prev.map(s => ({ ...s, selected: !allSelected })));
  };

  const handleResearchAll = async () => {
    const selected = suggestions.filter(s => s.selected);
    if (selected.length === 0) return;

    setResearching(true);
    setError(null);
    const results: Array<{ name: string; researchResult: unknown }> = [];

    for (let i = 0; i < selected.length; i++) {
      setProgress({ current: i + 1, total: selected.length, currentName: selected[i].name });

      try {
        const response = await fetch("/api/research", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ productName: selected[i].name, nicheId }),
        });

        if (response.ok) {
          const researchResult = await response.json();
          results.push({ name: selected[i].name, researchResult });
        } else {
          results.push({ name: selected[i].name, researchResult: null });
        }
      } catch {
        results.push({ name: selected[i].name, researchResult: null });
      }
    }

    setResearching(false);
    setProgress(null);
    onBatchComplete(results);
  };

  const selectedCount = suggestions.filter(s => s.selected).length;

  return (
    <div className="space-y-6">
      {/* Search Input */}
      <div className="flex gap-3">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleDiscover()}
          placeholder='e.g., "best Japanese gyutos under $200"'
          className="flex-1"
          disabled={discovering || researching}
        />
        <button
          type="button"
          onClick={handleDiscover}
          disabled={discovering || researching || !query.trim()}
          className="btn btn-primary"
        >
          {discovering ? "Discovering..." : "Discover"}
        </button>
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-3">
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        </div>
      )}

      {/* Suggestions */}
      {suggestions.length > 0 && (
        <>
          <div className="flex justify-between items-center">
            <button type="button" onClick={toggleAll} className="text-sm text-blue-600 dark:text-blue-400 hover:underline">
              {suggestions.every(s => s.selected) ? "Deselect All" : "Select All"}
            </button>
            <span className="text-sm text-gray-500">{selectedCount} of {suggestions.length} selected</span>
          </div>

          <div className="space-y-3">
            {suggestions.map((suggestion, index) => (
              <label
                key={index}
                className={`flex items-start gap-3 p-4 border rounded-lg cursor-pointer transition-colors ${
                  suggestion.selected
                    ? "border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-900/20"
                    : "border-gray-200 dark:border-gray-700"
                }`}
              >
                <input
                  type="checkbox"
                  checked={suggestion.selected}
                  onChange={() => toggleSelection(index)}
                  className="mt-1"
                  disabled={researching}
                />
                <div className="flex-1">
                  <div className="font-medium text-gray-900 dark:text-white">{suggestion.name}</div>
                  <div className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                    {suggestion.steel_type} &middot; {suggestion.approximate_price}
                  </div>
                  <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">{suggestion.summary}</p>
                </div>
              </label>
            ))}
          </div>

          {/* Batch Research Button */}
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={handleResearchAll}
              disabled={researching || selectedCount === 0}
              className="btn btn-primary"
            >
              {researching
                ? `Researching ${progress?.current} of ${progress?.total}...`
                : `Research & Rate ${selectedCount} Product${selectedCount !== 1 ? "s" : ""}`}
            </button>
            {progress && (
              <span className="text-sm text-gray-500">
                {progress.currentName}
              </span>
            )}
          </div>

          {/* Progress Bar */}
          {researching && progress && (
            <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
              <div
                className="bg-blue-600 h-2 rounded-full transition-all"
                style={{ width: `${(progress.current / progress.total) * 100}%` }}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
```

**Step 2: Create `app/products/discover/page.tsx`**

```typescript
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";
import { DiscoverPageClient } from "./client";

async function getNiches() {
  const result = await sql`SELECT id, name, display_name FROM niches ORDER BY name`;
  return result as { id: number; name: string; display_name: string | null }[];
}

export default async function DiscoverPage() {
  const session = await getServerSession(authOptions);
  if (!session) {
    redirect("/auth/signin");
  }

  const niches = await getNiches();

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Discover Products</h1>
      </div>
      <DiscoverPageClient niches={niches} />
    </div>
  );
}
```

**Step 3: Create `app/products/discover/client.tsx`**

This client component handles niche selection and the batch-complete callback that creates draft products:

```typescript
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { DiscoveryPanel } from "@/components/DiscoveryPanel";

interface DiscoverPageClientProps {
  niches: { id: number; name: string; display_name: string | null }[];
}

export function DiscoverPageClient({ niches }: DiscoverPageClientProps) {
  const router = useRouter();
  const [nicheId, setNicheId] = useState(niches[0]?.id ?? 0);
  const [saving, setSaving] = useState(false);
  const [savedCount, setSavedCount] = useState(0);

  const handleBatchComplete = async (
    results: Array<{ name: string; researchResult: unknown }>
  ) => {
    setSaving(true);
    let count = 0;

    for (const { name, researchResult } of results) {
      if (!researchResult) continue;

      const research = researchResult as {
        ratings: Record<string, { score: number; confidence: string }>;
        types?: string[];
        tasting_notes?: string;
        pairing_suggestions?: string;
        summary?: string;
        sources?: { url: string; title: string }[];
      };

      // Extract scores from rated results
      const ratings: Record<string, number> = {};
      for (const [key, value] of Object.entries(research.ratings)) {
        ratings[key] = value.score;
      }

      try {
        const response = await fetch("/api/products", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            niche_id: nicheId,
            name,
            type: research.types || [],
            origin: "",
            ratings,
            tasting_notes: research.tasting_notes || "",
            pairing_suggestions: research.pairing_suggestions || "",
            cloudinary_url: "",
            images: [],
            status: "draft",
            research_data: {
              summary: research.summary || "",
              sources: research.sources || [],
              ratings: research.ratings,
              generated_at: new Date().toISOString(),
            },
          }),
        });

        if (response.ok) count++;
      } catch {
        // Continue with next product
      }
    }

    setSavedCount(count);
    setSaving(false);
  };

  if (savedCount > 0) {
    return (
      <div className="card text-center py-12">
        <h3 className="text-lg font-medium text-gray-900 dark:text-white">
          {savedCount} draft product{savedCount !== 1 ? "s" : ""} created
        </h3>
        <p className="mt-2 text-gray-500 dark:text-gray-400">
          Review and publish them from the products list.
        </p>
        <div className="flex justify-center gap-3 mt-4">
          <button
            onClick={() => router.push("/products?status=draft")}
            className="btn btn-primary"
          >
            View Drafts
          </button>
          <button
            onClick={() => { setSavedCount(0); }}
            className="btn btn-secondary"
          >
            Discover More
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Niche Selector */}
      <div className="card">
        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
          Niche
        </label>
        <select value={nicheId} onChange={(e) => setNicheId(parseInt(e.target.value))}>
          {niches.map((niche) => (
            <option key={niche.id} value={niche.id}>
              {niche.display_name || niche.name}
            </option>
          ))}
        </select>
      </div>

      {/* Discovery Panel */}
      <div className="card">
        <h2 className="text-lg font-semibold mb-4">
          {saving ? "Saving draft products..." : "What are you looking for?"}
        </h2>
        <DiscoveryPanel nicheId={nicheId} onBatchComplete={handleBatchComplete} />
      </div>
    </div>
  );
}
```

**Step 4: Add navigation link**

In `app/products/page.tsx`, add a "Discover" link next to the "+ Add Product" button:

```tsx
<div className="flex justify-between items-center">
  <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Products</h1>
  <div className="flex gap-3">
    <Link href="/products/discover" className="btn btn-secondary">
      Discover
    </Link>
    <Link href="/products/new" className="btn btn-primary">
      + Add Product
    </Link>
  </div>
</div>
```

**Step 5: Verify**

Go to http://localhost:3000/products/discover. Select "Kitchen Knives" niche. Type "best Japanese gyutos under $200". Click Discover. Should see 5-10 suggestions with checkboxes. Select a few, click "Research & Rate". Progress bar should advance. On completion, should show "X draft products created" with link to drafts view.

**Step 6: Commit**

```bash
git add components/DiscoveryPanel.tsx app/products/discover/page.tsx app/products/discover/client.tsx app/products/page.tsx
git commit -m "feat: add product discovery page with batch research workflow"
```

---

## Task 9: Affiliate URL Validation Warning

**Files:**
- Modify: `components/ProductForm.tsx`

**Step 1: Add warning display for affiliate URLs**

In the affiliate listings section, after the affiliate URL input, add a conditional warning:

```tsx
{listing.affiliate_url && !listing.affiliate_url.includes("axiomatiq-20") && (
  <p className="text-xs text-yellow-600 dark:text-yellow-400 mt-1">
    Missing affiliate tag &quot;axiomatiq-20&quot;
  </p>
)}
```

**Step 2: Default network to Amazon US**

In the `addListing` function, find the Amazon network and default to it:

```typescript
const addListing = () => {
  const amazonNetwork = networks.find(n => n.name.toLowerCase().includes("amazon"));
  setListings(prev => [...prev, {
    network_id: amazonNetwork?.id ?? networks[0]?.id ?? 0,
    external_id: "",
    affiliate_url: "",
    current_price: "",
    weight: "",
    unit: "",
  }]);
};
```

**Step 3: Verify**

Edit a product, add a listing, paste a URL without "axiomatiq-20" — should see yellow warning. Paste one with the tag — warning disappears.

**Step 4: Commit**

```bash
git add components/ProductForm.tsx
git commit -m "feat: add affiliate tag validation warning and default to Amazon US"
```

---

## Task 10: Update Anthropic Prompt for Generic Niche Support

**Files:**
- Modify: `lib/anthropic.ts`

**Step 1: Make the type prompt niche-aware**

The current prompt hardcodes cheese types. Update it to be generic:

Replace the type identification line in the prompt:

```typescript
const typeExamples: Record<string, string> = {
  cheese: "Soft, Semi-soft, Semi-hard, Hard, Blue, Fresh, Bloomy-rind, Washed-rind, Aged, Smoked",
  knives: "Gyuto, Santoku, Nakiri, Petty, Bread, Cleaver, Slicer, Specialty",
};

const typeHint = typeExamples[niche]
  ? `For ${niche}, common types include: ${typeExamples[niche]}.`
  : `Identify appropriate product types for this ${niche} product.`;

// In the prompt string, replace the cheese-specific line:
// OLD: "Also identify the product type(s). For cheese, common types include: ..."
// NEW:
`Also identify the product type(s). ${typeHint} Return 1-3 types that best describe this product.`
```

**Step 2: Verify**

Use the Research & Rate button on a knife product — types should come back as knife-appropriate types (Gyuto, Santoku, etc.) instead of cheese types.

**Step 3: Commit**

```bash
git add lib/anthropic.ts
git commit -m "feat: make AI type identification niche-aware"
```

---

## Task 11: End-to-End Verification

**No new files — verification only.**

**Step 1: Full discovery workflow**

1. Go to http://localhost:3000/products/discover
2. Select "Kitchen Knives" niche
3. Type "best nakiri knives" and click Discover
4. Select 2-3 suggestions
5. Click "Research & Rate 3 Products"
6. Wait for completion
7. Click "View Drafts"
8. Verify 3 draft products appear in list with "Draft" badge

**Step 2: Review a draft product**

1. Click on a draft knife product
2. Verify ratings are pre-filled with knife rubrics (edge_retention, etc.)
3. Verify Performance Notes and Recommended Uses are populated
4. Paste an image URL, click "Fetch & Upload"
5. Add an Amazon listing with affiliate URL containing "axiomatiq-20"
6. Save — product should move to "published"

**Step 3: Verify niche filter still works**

1. Go to http://localhost:3000/products
2. Click "Artisan Cheeses" pill — should show only cheese products
3. Click "Kitchen Knives" pill — should show only knife products
4. Click "All" — should show both

**Step 4: Commit (if any fixes needed)**

```bash
git add -A
git commit -m "fix: end-to-end verification fixes"
```

---

## Task Summary

| Task | Description | Files |
|------|-------------|-------|
| 1 | DB migration: status + images columns | `scripts/migrate.ts`, `lib/db.ts` |
| 2 | Seed EdgeMongers niche | `scripts/migrate.ts` |
| 3 | Products list: status filter tabs | `app/products/page.tsx` |
| 4 | Product API: status + images support | `app/api/products/route.ts`, `app/api/products/[id]/route.ts`, `components/ProductForm.tsx` |
| 5 | Multi-image gallery component | `components/ImageGallery.tsx`, `components/ProductForm.tsx` |
| 6 | Image fetch API endpoint | `app/api/images/fetch/route.ts` |
| 7 | Product discovery API | `app/api/discover/route.ts` |
| 8 | Discovery page UI | `app/products/discover/page.tsx`, `app/products/discover/client.tsx`, `components/DiscoveryPanel.tsx` |
| 9 | Affiliate URL validation | `components/ProductForm.tsx` |
| 10 | Generic niche type prompts | `lib/anthropic.ts` |
| 11 | End-to-end verification | None (testing only) |
