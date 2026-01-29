# Niche-Specific AI Prompt Templates Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add database-driven prompt templates per niche so AI generates richer, niche-appropriate descriptions and pairings.

**Architecture:** Database migration adds 4 columns to niches table. Anthropic client accepts prompt templates. Niche edit form gets new fields for configuring prompts. ProductForm uses dynamic labels.

**Tech Stack:** Next.js 15, TypeScript, Neon PostgreSQL, Tailwind CSS

---

## Task 1: Database Migration

**Files:**
- Modify: `scripts/migrate.ts`

**Step 1: Add the migration function**

Add this function before `main()` in `scripts/migrate.ts`:

```typescript
async function addNichePromptColumns() {
  console.log("\nAdding niche prompt columns...");

  // Check if columns already exist
  const columnCheck = await sql`
    SELECT column_name FROM information_schema.columns
    WHERE table_name = 'niches' AND column_name = 'description_prompt'
  `;

  if (columnCheck.length > 0) {
    console.log("Niche prompt columns already exist, skipping");
    return;
  }

  await sql`
    ALTER TABLE niches
    ADD COLUMN description_prompt TEXT,
    ADD COLUMN description_field_label VARCHAR(100) DEFAULT 'Tasting Notes',
    ADD COLUMN pairing_prompt TEXT,
    ADD COLUMN pairing_field_label VARCHAR(100) DEFAULT 'Pairing Suggestions'
  `;
  console.log("Added prompt template columns to niches table");

  // Seed cheese niche with rich prompts
  await sql`
    UPDATE niches
    SET
      description_prompt = '3-4 sentences covering: (1) visual appearance including rind/exterior, (2) texture when eaten, (3) specific flavor notes and taste progression, (4) aroma characteristics, (5) ideal serving temperature. Write in an engaging, descriptive style for food enthusiasts.',
      description_field_label = 'Tasting Notes',
      pairing_prompt = '2-3 sentences covering: (1) specific wine or beverage pairings with named varietals, (2) complementary foods like fruits, breads, or accompaniments, (3) serving context. Be specific rather than generic.',
      pairing_field_label = 'Pairing Suggestions'
    WHERE slug = 'cheese'
  `;
  console.log("Seeded cheese niche with prompt templates");
}
```

**Step 2: Call the new function from main()**

Update `main()` to call `addNichePromptColumns()`:

```typescript
async function main() {
  try {
    await createSchema();
    await seedInitialData();
    await migrateExistingData();
    await addNichePromptColumns();
    console.log("\n=== Migration completed successfully! ===");
    process.exit(0);
  } catch (error) {
    console.error("Migration failed:", error);
    process.exit(1);
  }
}
```

**Step 3: Run the migration**

Run: `npm run migrate`

Expected: "Added prompt template columns to niches table" and "Seeded cheese niche with prompt templates"

**Step 4: Verify in database**

Run: `psql` query to verify columns exist (optional manual check)

---

## Task 2: Update TypeScript Types

**Files:**
- Modify: `lib/db.ts`

**Step 1: Update the Niche interface**

Find the `Niche` interface (around line 12-18) and replace with:

```typescript
export interface Niche {
  id: number;
  name: string;
  slug: string;
  display_name: string | null;
  description_prompt: string | null;
  description_field_label: string | null;
  pairing_prompt: string | null;
  pairing_field_label: string | null;
  created_at: Date;
}
```

**Step 2: Verify TypeScript compiles**

Run: `npm run lint`

Expected: No errors

---

## Task 3: Update Anthropic Client

**Files:**
- Modify: `lib/anthropic.ts`

**Step 1: Update the function signature and interface**

Replace the entire `lib/anthropic.ts` file:

```typescript
// lib/anthropic.ts

export interface RatingWithConfidence {
  score: number;
  confidence: "high" | "medium" | "low";
}

export interface ResearchAnalysis {
  ratings: Record<string, RatingWithConfidence>;
  summary: string;
  tasting_notes?: string;
  pairing_suggestions?: string;
}

export interface PromptTemplates {
  descriptionPrompt: string | null;
  pairingPrompt: string | null;
}

const DEFAULT_DESCRIPTION_PROMPT = "Descriptive notes based on research";
const DEFAULT_PAIRING_PROMPT = "Recommendations based on research";

export async function analyzeProductResearch(
  productName: string,
  niche: string,
  rubrics: { metric_key: string; display_name: string; min_value: number; max_value: number }[],
  searchContent: string,
  prompts: PromptTemplates
): Promise<ResearchAnalysis> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY environment variable is required");
  }

  const rubricDescriptions = rubrics
    .map((r) => `- ${r.metric_key} (${r.display_name}): ${r.min_value}-${r.max_value} scale`)
    .join("\n");

  // Build the JSON schema based on which prompts are provided
  const descriptionPrompt = prompts.descriptionPrompt || DEFAULT_DESCRIPTION_PROMPT;
  const includePairings = prompts.pairingPrompt !== null;
  const pairingPrompt = prompts.pairingPrompt || DEFAULT_PAIRING_PROMPT;

  let jsonSchema = `{
  "ratings": {
    "metric_key": { "score": 7, "confidence": "high" }
  },
  "summary": "2-3 sentence summary of what the research sources say about this product",
  "tasting_notes": "${descriptionPrompt}"`;

  if (includePairings) {
    jsonSchema += `,
  "pairing_suggestions": "${pairingPrompt}"`;
  }

  jsonSchema += `
}`;

  const prompt = `You are rating ${niche} products for an affiliate website. Given this research about "${productName}":

<research>
${searchContent}
</research>

Rate the product on these metrics:
${rubricDescriptions}

Determine confidence based on source agreement:
- "high": 3+ sources agree or clear consensus
- "medium": 1-2 sources, or mixed opinions
- "low": No direct sources, you are extrapolating

Return ONLY valid JSON (no markdown, no explanation):
${jsonSchema}`;

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-3-5-haiku-latest",
      max_tokens: 1024,
      messages: [
        {
          role: "user",
          content: prompt,
        },
      ],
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

  try {
    return JSON.parse(content) as ResearchAnalysis;
  } catch {
    throw new Error(`Failed to parse Anthropic response as JSON: ${content}`);
  }
}
```

**Step 2: Verify TypeScript compiles**

Run: `npm run lint`

Expected: Errors about missing `prompts` argument (we'll fix in next tasks)

---

## Task 4: Update Research Pipeline

**Files:**
- Modify: `lib/research.ts`

**Step 1: Update to accept and pass prompts**

Replace the entire `lib/research.ts` file:

```typescript
// lib/research.ts

import { searchProduct, TavilySearchResult } from "./tavily";
import { analyzeProductResearch, ResearchAnalysis, PromptTemplates } from "./anthropic";

export interface ResearchResult extends ResearchAnalysis {
  sources: { url: string; title: string }[];
  searchQuery: string;
}

export async function researchAndRateProduct(
  productName: string,
  niche: string,
  rubrics: { metric_key: string; display_name: string; min_value: number; max_value: number }[],
  prompts: PromptTemplates
): Promise<ResearchResult> {
  // Step 1: Search for product information
  const searchResponse = await searchProduct(productName, niche);

  // Step 2: Format search results for analysis
  const searchContent = searchResponse.results
    .map(
      (r: TavilySearchResult, i: number) =>
        `[Source ${i + 1}: ${r.title}]\n${r.content}\n`
    )
    .join("\n---\n");

  // Step 3: Analyze with Claude Haiku
  const analysis = await analyzeProductResearch(
    productName,
    niche,
    rubrics,
    searchContent,
    prompts
  );

  return {
    ...analysis,
    sources: searchResponse.results.map((r: TavilySearchResult) => ({
      url: r.url,
      title: r.title,
    })),
    searchQuery: searchResponse.query,
  };
}
```

**Step 2: Verify TypeScript compiles**

Run: `npm run lint`

Expected: Errors about missing `prompts` argument in API route (we'll fix next)

---

## Task 5: Update Research API Route

**Files:**
- Modify: `app/api/research/route.ts`

**Step 1: Update to fetch and pass niche prompts**

Replace the entire `app/api/research/route.ts` file:

```typescript
// app/api/research/route.ts

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getRubricsForNiche, sql } from "@/lib/db";
import { researchAndRateProduct } from "@/lib/research";

export async function POST(request: NextRequest) {
  // Auth check
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { productName, nicheId } = body;

    if (!productName || !nicheId) {
      return NextResponse.json(
        { error: "productName and nicheId are required" },
        { status: 400 }
      );
    }

    // Get niche with prompt templates
    const niches = await sql`
      SELECT id, name, description_prompt, pairing_prompt
      FROM niches WHERE id = ${nicheId} LIMIT 1
    `;
    if (niches.length === 0) {
      return NextResponse.json({ error: "Niche not found" }, { status: 404 });
    }
    const niche = niches[0];

    // Get rubrics for this niche
    const rubrics = await getRubricsForNiche(nicheId);

    // Run research pipeline with niche-specific prompts
    const result = await researchAndRateProduct(
      productName,
      niche.name as string,
      rubrics.map((r) => ({
        metric_key: r.metric_key,
        display_name: r.display_name,
        min_value: r.min_value,
        max_value: r.max_value,
      })),
      {
        descriptionPrompt: niche.description_prompt as string | null,
        pairingPrompt: niche.pairing_prompt as string | null,
      }
    );

    return NextResponse.json(result);
  } catch (error) {
    console.error("Research error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Research failed" },
      { status: 500 }
    );
  }
}
```

**Step 2: Verify no lint errors**

Run: `npm run lint`

Expected: No errors

**Step 3: Verify dev server starts**

Run: `npm run dev`

Expected: Server starts on localhost:3000

---

## Task 6: Update Niche Edit Form - State and Data

**Files:**
- Modify: `app/niches/[id]/page.tsx`

**Step 1: Update NicheData interface**

Find the `NicheData` interface (around line 21-28) and replace with:

```typescript
interface NicheData {
  id: number;
  name: string;
  slug: string;
  display_name: string | null;
  description_prompt: string | null;
  description_field_label: string | null;
  pairing_prompt: string | null;
  pairing_field_label: string | null;
  rubrics: Rubric[];
  trusted_sources: TrustedSource[];
}
```

**Step 2: Update formData state**

Find the `formData` useState (around line 40-44) and replace with:

```typescript
const [formData, setFormData] = useState({
  name: "",
  slug: "",
  display_name: "",
  description_prompt: "",
  description_field_label: "Tasting Notes",
  pairing_prompt: "",
  pairing_field_label: "Pairing Suggestions",
  pairing_enabled: true,
});
```

**Step 3: Update useEffect data loading**

Find the useEffect that loads niche data (around line 49-66) and replace the setFormData call:

```typescript
useEffect(() => {
  fetch(`/api/niches/${nicheId}`)
    .then((res) => res.json())
    .then((data: NicheData) => {
      setFormData({
        name: data.name,
        slug: data.slug,
        display_name: data.display_name || "",
        description_prompt: data.description_prompt || "",
        description_field_label: data.description_field_label || "Tasting Notes",
        pairing_prompt: data.pairing_prompt || "",
        pairing_field_label: data.pairing_field_label || "Pairing Suggestions",
        pairing_enabled: data.pairing_prompt !== null,
      });
      setRubrics(data.rubrics || []);
      setTrustedSources(data.trusted_sources || []);
      setLoading(false);
    })
    .catch((err) => {
      setError(err.message);
      setLoading(false);
    });
}, [nicheId]);
```

**Step 4: Update handleSubmit**

Find the handleSubmit function (around line 107-138) and update the body:

```typescript
const handleSubmit = async (e: React.FormEvent) => {
  e.preventDefault();
  setSaving(true);
  setError(null);

  try {
    const validRubrics = rubrics.filter((r) => r.metric_key && r.display_name);
    const validSources = trustedSources.filter((s) => s.domain);

    const response = await fetch(`/api/niches/${nicheId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: formData.name,
        slug: formData.slug,
        display_name: formData.display_name,
        description_prompt: formData.description_prompt || null,
        description_field_label: formData.description_field_label || "Tasting Notes",
        pairing_prompt: formData.pairing_enabled ? (formData.pairing_prompt || null) : null,
        pairing_field_label: formData.pairing_enabled ? (formData.pairing_field_label || "Pairing Suggestions") : null,
        rubrics: validRubrics,
        trusted_sources: validSources,
      }),
    });

    if (!response.ok) {
      const data = await response.json();
      throw new Error(data.error || "Failed to update niche");
    }

    router.push("/niches");
    router.refresh();
  } catch (err) {
    setError(err instanceof Error ? err.message : "Unknown error");
  } finally {
    setSaving(false);
  }
};
```

---

## Task 7: Update Niche Edit Form - UI

**Files:**
- Modify: `app/niches/[id]/page.tsx`

**Step 1: Add AI Prompt Templates card**

After the "Basic Information" card (after line 226), add this new card:

```typescript
{/* AI Prompt Templates */}
<div className="card">
  <h2 className="text-lg font-semibold mb-4">AI Prompt Templates</h2>
  <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
    Configure how the AI generates descriptions and pairings for products in this niche.
  </p>

  {/* Description Field */}
  <div className="space-y-4 mb-6">
    <h3 className="font-medium text-gray-700 dark:text-gray-300">Description Field</h3>
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div>
        <label>Field Label</label>
        <input
          type="text"
          value={formData.description_field_label}
          onChange={(e) => setFormData({ ...formData, description_field_label: e.target.value })}
          placeholder="e.g., Tasting Notes, Sound & Feel"
          disabled={saving}
        />
      </div>
    </div>
    <div>
      <label>AI Prompt Instructions</label>
      <textarea
        value={formData.description_prompt}
        onChange={(e) => setFormData({ ...formData, description_prompt: e.target.value })}
        rows={4}
        placeholder="Instructions for AI on how to write the description..."
        disabled={saving}
        className="font-mono text-sm"
      />
      <p className="text-xs text-gray-400 mt-1">
        Describe what the AI should include: structure, tone, specific elements to cover.
      </p>
    </div>
  </div>

  {/* Pairing Field */}
  <div className="space-y-4 border-t dark:border-gray-700 pt-4">
    <div className="flex items-center gap-3">
      <input
        type="checkbox"
        id="pairing_enabled"
        checked={formData.pairing_enabled}
        onChange={(e) => setFormData({ ...formData, pairing_enabled: e.target.checked })}
        disabled={saving}
        className="h-4 w-4 rounded border-gray-300"
      />
      <label htmlFor="pairing_enabled" className="font-medium text-gray-700 dark:text-gray-300">
        Enable Pairing/Recommendation Field
      </label>
    </div>

    {formData.pairing_enabled && (
      <>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label>Field Label</label>
            <input
              type="text"
              value={formData.pairing_field_label}
              onChange={(e) => setFormData({ ...formData, pairing_field_label: e.target.value })}
              placeholder="e.g., Pairing Suggestions, Best Uses"
              disabled={saving}
            />
          </div>
        </div>
        <div>
          <label>AI Prompt Instructions</label>
          <textarea
            value={formData.pairing_prompt}
            onChange={(e) => setFormData({ ...formData, pairing_prompt: e.target.value })}
            rows={4}
            placeholder="Instructions for AI on how to write pairings/recommendations..."
            disabled={saving}
            className="font-mono text-sm"
          />
          <p className="text-xs text-gray-400 mt-1">
            Describe what pairings or recommendations the AI should suggest.
          </p>
        </div>
      </>
    )}
  </div>
</div>
```

**Step 2: Verify no lint errors**

Run: `npm run lint`

Expected: No errors

---

## Task 8: Update Niche API Route

**Files:**
- Modify: `app/api/niches/[id]/route.ts`

**Step 1: Update GET to include new columns**

The query already uses `SELECT *` so it will include new columns automatically. No change needed for GET.

**Step 2: Update PUT to handle new columns**

Find the PUT handler's UPDATE query (around line 60-64) and replace:

```typescript
// Update niche
await sql`
  UPDATE niches
  SET
    name = ${name},
    slug = ${slug},
    display_name = ${display_name || null},
    description_prompt = ${body.description_prompt || null},
    description_field_label = ${body.description_field_label || 'Tasting Notes'},
    pairing_prompt = ${body.pairing_prompt || null},
    pairing_field_label = ${body.pairing_field_label || null}
  WHERE id = ${nicheId}
`;
```

**Step 3: Verify no lint errors**

Run: `npm run lint`

Expected: No errors

---

## Task 9: Update ProductForm Dynamic Labels

**Files:**
- Modify: `components/ProductForm.tsx`

**Step 1: Update ProductFormProps to include niche**

Find the `ProductFormProps` interface (around line 11-25) and update:

```typescript
interface ProductFormProps {
  product?: Product & { listings?: Array<{
    id: number;
    network_id: number;
    network_name: string;
    external_id: string | null;
    affiliate_url: string | null;
    current_price: number | null;
    weight: string | null;
    unit: string | null;
  }> };
  niches: (Niche & {
    description_field_label?: string | null;
    pairing_field_label?: string | null;
  })[];
  networks: AffiliateNetwork[];
  initialNicheId?: number;
}
```

**Step 2: Add import for Niche type**

Update the import from `@/lib/db` (around line 5):

```typescript
import { Product, RatingRubric, Niche, AffiliateNetwork } from "@/lib/db";
```

**Step 3: Get current niche for labels**

After the `formData` useState (around line 51), add:

```typescript
const currentNiche = niches.find(n => n.id === formData.niche_id);
const descriptionLabel = currentNiche?.description_field_label || "Tasting Notes";
const pairingLabel = currentNiche?.pairing_field_label;
```

**Step 4: Update the Notes section labels**

Find the "Notes & Descriptions" card (around line 291-315) and replace:

```typescript
{/* Notes */}
<div className="card">
  <h2 className="text-lg font-semibold mb-4">Notes & Descriptions</h2>
  <div className="space-y-4">
    <div>
      <label>{descriptionLabel}</label>
      <textarea
        value={formData.tasting_notes}
        onChange={(e) => setFormData(prev => ({ ...prev, tasting_notes: e.target.value }))}
        rows={4}
        placeholder={`Describe the product's characteristics...`}
        disabled={loading}
      />
    </div>
    {pairingLabel && (
      <div>
        <label>{pairingLabel}</label>
        <textarea
          value={formData.pairing_suggestions}
          onChange={(e) => setFormData(prev => ({ ...prev, pairing_suggestions: e.target.value }))}
          rows={4}
          placeholder="Recommended pairings..."
          disabled={loading}
        />
      </div>
    )}
  </div>
</div>
```

**Step 5: Verify no lint errors**

Run: `npm run lint`

Expected: No errors

---

## Task 10: End-to-End Verification

**Step 1: Run migration**

Run: `npm run migrate`

Expected: Columns added successfully

**Step 2: Start dev server**

Run: `npm run dev`

Expected: Server starts without errors

**Step 3: Test niche edit form**

1. Go to http://localhost:3000/niches
2. Click on "Cheese" niche
3. Verify new "AI Prompt Templates" section appears
4. Verify cheese prompts are pre-populated
5. Make a small edit, save, verify it persists

**Step 4: Test AI research**

1. Go to http://localhost:3000/products/new
2. Select "Cheese" niche
3. Enter product name "Gruyère"
4. Click "Research & Rate"
5. Verify AI generates rich, detailed tasting notes (3-4 sentences covering visual, texture, flavor, aroma)
6. Verify pairing suggestions are specific (named wines, specific foods)

**Step 5: Commit all changes**

```bash
git add scripts/migrate.ts lib/db.ts lib/anthropic.ts lib/research.ts
git add app/api/research/route.ts app/api/niches/[id]/route.ts
git add app/niches/[id]/page.tsx components/ProductForm.tsx
git commit -m "feat: add niche-specific AI prompt templates

- Add database columns for description/pairing prompts and labels
- Update Anthropic client to use niche-specific prompts
- Add prompt template editing UI to niche management
- Make ProductForm labels dynamic based on niche config
- Seed cheese niche with rich prompt templates"
```

---

## Summary

| Task | Files | Description |
|------|-------|-------------|
| 1 | `scripts/migrate.ts` | Add database columns + seed cheese prompts |
| 2 | `lib/db.ts` | Update Niche TypeScript interface |
| 3 | `lib/anthropic.ts` | Accept prompt templates, build dynamic prompt |
| 4 | `lib/research.ts` | Pass prompts through pipeline |
| 5 | `app/api/research/route.ts` | Fetch niche prompts, pass to pipeline |
| 6 | `app/niches/[id]/page.tsx` | Add state and data handling |
| 7 | `app/niches/[id]/page.tsx` | Add prompt template UI |
| 8 | `app/api/niches/[id]/route.ts` | Handle new columns in PUT |
| 9 | `components/ProductForm.tsx` | Dynamic field labels |
| 10 | Manual testing | Verify full flow works |
