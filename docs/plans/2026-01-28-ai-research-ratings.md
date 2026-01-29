# AI Research & Ratings Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a "Research & Rate" button to ProductForm that uses Tavily + Claude Haiku to auto-generate ratings with confidence badges.

**Architecture:** Three new lib files (tavily, anthropic, research orchestrator), one API route, one UI component, and modifications to existing RatingInput and ProductForm.

**Tech Stack:** Next.js 15, TypeScript, Tavily API, Anthropic Claude Haiku, Tailwind CSS

---

## Task 1: Tavily API Client

**Files:**
- Create: `lib/tavily.ts`

**Step 1: Create the Tavily client**

```typescript
// lib/tavily.ts

export interface TavilySearchResult {
  title: string;
  url: string;
  content: string;
  score: number;
}

export interface TavilyResponse {
  results: TavilySearchResult[];
  query: string;
}

export async function searchProduct(
  productName: string,
  niche: string
): Promise<TavilyResponse> {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) {
    throw new Error("TAVILY_API_KEY environment variable is required");
  }

  const query = `"${productName}" ${niche} review OR rating OR taste`;

  const response = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      search_depth: "basic",
      include_answer: false,
      include_raw_content: false,
      max_results: 6,
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Tavily API error: ${error}`);
  }

  const data = await response.json();
  return {
    results: data.results || [],
    query,
  };
}
```

**Step 2: Verify the file compiles**

Run: `cd C:\Users\danny\dev\Projects\TasteMongers\api_db_ratings && npx tsc --noEmit lib/tavily.ts`

Expected: No errors (or only errors about missing module resolution, which is fine)

---

## Task 2: Anthropic API Client

**Files:**
- Create: `lib/anthropic.ts`

**Step 1: Create the Anthropic client**

```typescript
// lib/anthropic.ts

export interface RatingWithConfidence {
  score: number;
  confidence: "high" | "medium" | "low";
}

export interface ResearchAnalysis {
  ratings: Record<string, RatingWithConfidence>;
  summary: string;
  tasting_notes: string;
  pairing_suggestions: string;
}

export async function analyzeProductResearch(
  productName: string,
  niche: string,
  rubrics: { metric_key: string; display_name: string; min_value: number; max_value: number }[],
  searchContent: string
): Promise<ResearchAnalysis> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY environment variable is required");
  }

  const rubricDescriptions = rubrics
    .map((r) => `- ${r.metric_key} (${r.display_name}): ${r.min_value}-${r.max_value} scale`)
    .join("\n");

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
{
  "ratings": {
    "metric_key": { "score": 7, "confidence": "high" }
  },
  "summary": "2-3 sentence summary of research findings",
  "tasting_notes": "Descriptive tasting notes based on research",
  "pairing_suggestions": "Pairing recommendations based on research"
}`;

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

**Step 2: Verify the file compiles**

Run: `cd C:\Users\danny\dev\Projects\TasteMongers\api_db_ratings && npx tsc --noEmit lib/anthropic.ts`

Expected: No errors

---

## Task 3: Research Pipeline Orchestrator

**Files:**
- Create: `lib/research.ts`

**Step 1: Create the orchestrator**

```typescript
// lib/research.ts

import { searchProduct, TavilySearchResult } from "./tavily";
import { analyzeProductResearch, ResearchAnalysis } from "./anthropic";

export interface ResearchResult extends ResearchAnalysis {
  sources: { url: string; title: string }[];
  searchQuery: string;
}

export async function researchAndRateProduct(
  productName: string,
  niche: string,
  rubrics: { metric_key: string; display_name: string; min_value: number; max_value: number }[]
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
    searchContent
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

**Step 2: Verify the file compiles**

Run: `cd C:\Users\danny\dev\Projects\TasteMongers\api_db_ratings && npx tsc --noEmit lib/research.ts`

Expected: No errors

---

## Task 4: Research API Route

**Files:**
- Create: `app/api/research/route.ts`

**Step 1: Create the API route**

```typescript
// app/api/research/route.ts

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getRubricsForNiche, getNiches } from "@/lib/db";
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

    // Get niche name
    const niches = await getNiches();
    const niche = niches.find((n) => n.id === nicheId);
    if (!niche) {
      return NextResponse.json({ error: "Niche not found" }, { status: 404 });
    }

    // Get rubrics for this niche
    const rubrics = await getRubricsForNiche(nicheId);

    // Run research pipeline
    const result = await researchAndRateProduct(
      productName,
      niche.name,
      rubrics.map((r) => ({
        metric_key: r.metric_key,
        display_name: r.display_name,
        min_value: r.min_value,
        max_value: r.max_value,
      }))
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

**Step 2: Verify dev server starts**

Run: `cd C:\Users\danny\dev\Projects\TasteMongers\api_db_ratings && npm run dev`

Expected: Server starts without errors on localhost:3000

---

## Task 5: Update RatingInput with Confidence Badges

**Files:**
- Modify: `components/RatingInput.tsx`

**Step 1: Update the component interface and rendering**

Replace the entire file with:

```typescript
"use client";

import { RatingRubric } from "@/lib/db";

export type ConfidenceLevel = "high" | "medium" | "low";

interface RatingInputProps {
  rubrics: RatingRubric[];
  values: Record<string, number>;
  onChange: (ratings: Record<string, number>) => void;
  disabled?: boolean;
  confidence?: Record<string, ConfidenceLevel>;
}

const confidenceColors: Record<ConfidenceLevel, string> = {
  high: "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300",
  medium: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-300",
  low: "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-300",
};

export function RatingInput({ rubrics, values, onChange, disabled, confidence }: RatingInputProps) {
  const handleChange = (key: string, value: number) => {
    onChange({
      ...values,
      [key]: value,
    });
  };

  return (
    <div className="space-y-4">
      {rubrics.map((rubric) => (
        <div key={rubric.metric_key} className="space-y-2">
          <div className="flex justify-between items-center">
            <div className="flex items-center gap-2">
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {rubric.display_name}
              </label>
              {confidence?.[rubric.metric_key] && (
                <span
                  className={`text-xs px-2 py-0.5 rounded-full ${
                    confidenceColors[confidence[rubric.metric_key]]
                  }`}
                >
                  {confidence[rubric.metric_key]}
                </span>
              )}
            </div>
            <span className="text-sm font-bold text-blue-600 dark:text-blue-400">
              {values[rubric.metric_key] || rubric.min_value}
            </span>
          </div>
          {rubric.description && (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {rubric.description}
            </p>
          )}
          <input
            type="range"
            min={rubric.min_value}
            max={rubric.max_value}
            step={1}
            value={values[rubric.metric_key] || rubric.min_value}
            onChange={(e) => handleChange(rubric.metric_key, parseInt(e.target.value))}
            disabled={disabled}
            className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer dark:bg-gray-700 accent-blue-600"
          />
          <div className="flex justify-between text-xs text-gray-400">
            <span>{rubric.min_value}</span>
            <span>{rubric.max_value}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
```

**Step 2: Verify no TypeScript errors**

Run: `cd C:\Users\danny\dev\Projects\TasteMongers\api_db_ratings && npm run lint`

Expected: No errors

---

## Task 6: Create ResearchPanel Component

**Files:**
- Create: `components/ResearchPanel.tsx`

**Step 1: Create the research panel**

```typescript
"use client";

import { useState } from "react";
import { ConfidenceLevel } from "./RatingInput";

interface ResearchResult {
  ratings: Record<string, { score: number; confidence: ConfidenceLevel }>;
  summary: string;
  tasting_notes: string;
  pairing_suggestions: string;
  sources: { url: string; title: string }[];
}

interface ResearchPanelProps {
  productName: string;
  nicheId: number;
  onResearchComplete: (result: ResearchResult) => void;
  disabled?: boolean;
}

export function ResearchPanel({
  productName,
  nicheId,
  onResearchComplete,
  disabled,
}: ResearchPanelProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ResearchResult | null>(null);

  const runResearch = async () => {
    if (!productName.trim()) {
      setError("Enter a product name first");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productName, nicheId }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Research failed");
      }

      const data = await response.json();
      setResult(data);
      onResearchComplete(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={runResearch}
          disabled={disabled || loading || !productName.trim()}
          className="btn btn-secondary flex items-center gap-2"
        >
          {loading ? (
            <>
              <svg
                className="animate-spin h-4 w-4"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                />
              </svg>
              Researching...
            </>
          ) : (
            <>
              <svg
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
              Research & Rate
            </>
          )}
        </button>
        {!productName.trim() && (
          <span className="text-sm text-gray-500">Enter product name first</span>
        )}
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-3">
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        </div>
      )}

      {result && (
        <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4 space-y-3">
          <div className="flex items-center gap-2 text-blue-800 dark:text-blue-300">
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
            <span className="font-medium">AI Research Complete</span>
          </div>
          <p className="text-sm text-gray-700 dark:text-gray-300">{result.summary}</p>
          {result.sources.length > 0 && (
            <div className="text-xs text-gray-500 dark:text-gray-400">
              <span className="font-medium">Sources:</span>{" "}
              {result.sources.map((s, i) => (
                <span key={i}>
                  <a
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    {s.title}
                  </a>
                  {i < result.sources.length - 1 && ", "}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
```

**Step 2: Verify no TypeScript errors**

Run: `cd C:\Users\danny\dev\Projects\TasteMongers\api_db_ratings && npm run lint`

Expected: No errors

---

## Task 7: Integrate ResearchPanel into ProductForm

**Files:**
- Modify: `components/ProductForm.tsx`

**Step 1: Add imports at the top of the file**

Add after the existing imports (around line 5):

```typescript
import { ResearchPanel } from "./ResearchPanel";
import { ConfidenceLevel } from "./RatingInput";
```

**Step 2: Add confidence state**

Add after the `listings` useState (around line 61):

```typescript
const [ratingConfidence, setRatingConfidence] = useState<Record<string, ConfidenceLevel>>({});
```

**Step 3: Add research complete handler**

Add after the `handleProductFound` function (around line 109):

```typescript
const handleResearchComplete = (result: {
  ratings: Record<string, { score: number; confidence: ConfidenceLevel }>;
  tasting_notes: string;
  pairing_suggestions: string;
}) => {
  // Extract scores and confidence separately
  const scores: Record<string, number> = {};
  const confidence: Record<string, ConfidenceLevel> = {};

  for (const [key, value] of Object.entries(result.ratings)) {
    scores[key] = value.score;
    confidence[key] = value.confidence;
  }

  setFormData(prev => ({
    ...prev,
    ratings: { ...prev.ratings, ...scores },
    tasting_notes: prev.tasting_notes || result.tasting_notes,
    pairing_suggestions: prev.pairing_suggestions || result.pairing_suggestions,
  }));
  setRatingConfidence(confidence);
};
```

**Step 4: Add ResearchPanel to the form**

Replace the ASIN Lookup card section (around lines 224-227) with:

```typescript
{/* AI Research */}
<div className="card">
  <h2 className="text-lg font-semibold mb-4">AI Research & Rating</h2>
  <ResearchPanel
    productName={formData.name}
    nicheId={formData.niche_id}
    onResearchComplete={handleResearchComplete}
    disabled={loading}
  />
</div>

{/* ASIN Lookup */}
<div className="card">
  <h2 className="text-lg font-semibold mb-4">Amazon Product Lookup</h2>
  <AsinLookup onProductFound={handleProductFound} disabled={loading} />
</div>
```

**Step 5: Pass confidence to RatingInput**

Find the RatingInput component (around line 243-248) and add the confidence prop:

```typescript
<RatingInput
  rubrics={rubrics}
  values={formData.ratings}
  onChange={(ratings) => setFormData(prev => ({ ...prev, ratings }))}
  disabled={loading}
  confidence={ratingConfidence}
/>
```

**Step 6: Verify no TypeScript errors**

Run: `cd C:\Users\danny\dev\Projects\TasteMongers\api_db_ratings && npm run lint`

Expected: No errors

---

## Task 8: End-to-End Verification

**Step 1: Start the dev server**

Run: `cd C:\Users\danny\dev\Projects\TasteMongers\api_db_ratings && npm run dev`

**Step 2: Manual test**

1. Navigate to http://localhost:3000/products/new
2. Select "Cheese" niche
3. Enter a product name like "Brie de Meaux"
4. Click "Research & Rate"
5. Verify:
   - Loading spinner appears
   - Research summary appears after completion
   - Ratings are auto-filled with confidence badges
   - Tasting notes and pairings are populated
   - You can adjust sliders and save

**Step 3: Commit all changes**

```bash
cd C:\Users\danny\dev\Projects\TasteMongers\api_db_ratings
git add lib/tavily.ts lib/anthropic.ts lib/research.ts
git add app/api/research/route.ts
git add components/ResearchPanel.tsx components/RatingInput.tsx components/ProductForm.tsx
git commit -m "feat: add AI research & rating with Tavily + Claude Haiku

- Add Tavily API client for product research
- Add Anthropic API client for rating generation
- Add research pipeline orchestrator
- Add /api/research endpoint
- Add ResearchPanel component with loading states
- Add confidence badges to RatingInput
- Integrate into ProductForm"
```

---

## Summary

| Task | Files | Description |
|------|-------|-------------|
| 1 | `lib/tavily.ts` | Tavily search client |
| 2 | `lib/anthropic.ts` | Claude Haiku client |
| 3 | `lib/research.ts` | Pipeline orchestrator |
| 4 | `app/api/research/route.ts` | API endpoint |
| 5 | `components/RatingInput.tsx` | Add confidence badges |
| 6 | `components/ResearchPanel.tsx` | Research button + results |
| 7 | `components/ProductForm.tsx` | Integration |
| 8 | Manual testing | Verify full flow |
