# Discover Amazon Search — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Auto-find Amazon product URLs during the discover step so the user can verify availability before running the research pipeline.

**Architecture:** Add `searchAmazon()` to `lib/tavily.ts`, call it in parallel from `/api/discover`, and display results inline in `DiscoveryPanel`. Fallback to constructed Amazon search URLs when no direct product page is found.

**Tech Stack:** Tavily API, Next.js API routes, React client component

---

### Task 1: Add `searchAmazon()` to Tavily lib

**Files:**
- Modify: `lib/tavily.ts`

**Step 1: Add the function**

Append to `lib/tavily.ts` after the existing `searchProduct` function:

```typescript
export async function searchAmazon(
  productName: string
): Promise<{ url: string; direct: boolean }> {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) {
    return { url: buildAmazonFallbackUrl(productName), direct: false };
  }

  try {
    const response = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: apiKey,
        query: `site:amazon.com "${productName}"`,
        search_depth: "basic",
        include_answer: false,
        include_raw_content: false,
        max_results: 3,
      }),
    });

    if (!response.ok) {
      return { url: buildAmazonFallbackUrl(productName), direct: false };
    }

    const data = await response.json();
    const productUrl = (data.results || []).find(
      (r: TavilySearchResult) =>
        r.url.includes("/dp/") || r.url.includes("/gp/product/")
    );

    if (productUrl) {
      return { url: productUrl.url, direct: true };
    }

    return { url: buildAmazonFallbackUrl(productName), direct: false };
  } catch {
    return { url: buildAmazonFallbackUrl(productName), direct: false };
  }
}

function buildAmazonFallbackUrl(productName: string): string {
  return `https://www.amazon.com/s?k=${encodeURIComponent(productName)}&tag=axiomatiq-20`;
}
```

Key points:
- Never throws — always returns a result (best-effort)
- Returns `{ url, direct }` so the UI can distinguish real links from search fallbacks
- `buildAmazonFallbackUrl` is a private helper, not exported
- Reuses existing `TavilySearchResult` interface for the `find()` type

**Step 2: Commit**

```bash
git add lib/tavily.ts
git commit -m "feat: add searchAmazon() to Tavily lib"
```

---

### Task 2: Wire Amazon search into discover API

**Files:**
- Modify: `app/api/discover/route.ts`

**Step 1: Import and call searchAmazon**

Add import at top of file:

```typescript
import { searchAmazon } from "@/lib/tavily";
```

After parsing the Sonnet response (`const parsed = JSON.parse(cleaned);`), add parallel Amazon lookups before returning:

```typescript
    const cleaned = content.replace(/^```(?:json)?\s*\n?/i, "").replace(/\n?```\s*$/i, "").trim();
    const parsed = JSON.parse(cleaned);

    // Parallel Amazon URL lookups for each suggestion
    const amazonResults = await Promise.allSettled(
      parsed.suggestions.map((s: { name: string }) => searchAmazon(s.name))
    );

    const suggestions = parsed.suggestions.map(
      (s: Record<string, unknown>, i: number) => {
        const result = amazonResults[i];
        const amazon =
          result.status === "fulfilled"
            ? result.value
            : {
                url: `https://www.amazon.com/s?k=${encodeURIComponent(String(s.name))}&tag=axiomatiq-20`,
                direct: false,
              };
        return { ...s, amazonUrl: amazon.url, amazonUrlDirect: amazon.direct };
      }
    );

    return NextResponse.json({ suggestions });
```

This replaces the old `return NextResponse.json(parsed);` line.

**Step 2: Commit**

```bash
git add app/api/discover/route.ts
git commit -m "feat: parallel Amazon lookups in discover API"
```

---

### Task 3: Show Amazon links in DiscoveryPanel UI

**Files:**
- Modify: `components/DiscoveryPanel.tsx`

**Step 1: Update Suggestion interface**

Add Amazon fields to the `Suggestion` interface:

```typescript
interface Suggestion {
  name: string;
  brand: string;
  model: string;
  approximate_price: string;
  steel_type: string;
  summary: string;
  selected: boolean;
  amazonUrl?: string;
  amazonUrlDirect?: boolean;
}
```

**Step 2: Add Amazon link to suggestion cards**

In the suggestion card JSX, after the summary paragraph, add the Amazon link:

```tsx
<p className="text-sm text-gray-600 dark:text-gray-300 mt-1">{suggestion.summary}</p>
{suggestion.amazonUrl && (
  <a
    href={suggestion.amazonUrl}
    target="_blank"
    rel="noopener noreferrer"
    onClick={(e) => e.stopPropagation()}
    className={`inline-flex items-center gap-1 text-xs mt-2 ${
      suggestion.amazonUrlDirect
        ? "text-orange-600 dark:text-orange-400 hover:underline font-medium"
        : "text-gray-400 dark:text-gray-500 hover:underline italic"
    }`}
  >
    {suggestion.amazonUrlDirect ? "Amazon ↗" : "Search Amazon ↗"}
  </a>
)}
```

Key UI decisions:
- Direct links: orange, bold — stands out as a confirmed match
- Fallback links: muted gray, italic — signals "we didn't find an exact match"
- `stopPropagation` prevents clicking the link from toggling the checkbox
- `target="_blank"` opens in new tab so the user doesn't lose their discover session

**Step 3: Commit**

```bash
git add components/DiscoveryPanel.tsx
git commit -m "feat: show Amazon links in discover suggestions"
```

---

### Task 4: Manual verification

**Step 1: Start dev server**

```bash
npm run dev
```

**Step 2: Test the discover flow**

1. Go to `/products/discover`
2. Select a niche and enter a query (e.g., "best Japanese gyutos under $200")
3. Click Discover
4. Verify each suggestion shows an Amazon link
5. Click a few links — confirm they open Amazon in a new tab
6. Verify direct links show "Amazon ↗" in orange
7. Verify fallback links show "Search Amazon ↗" in muted gray italic
8. Confirm the research step still works as before (select products, click Research & Rate)

**Step 3: Build check**

```bash
npm run build
```

Verify no TypeScript or build errors.

**Step 4: Final commit (if any fixes needed)**

```bash
git add -A
git commit -m "fix: address issues from manual testing"
```

---

### Task 5: Lint and final cleanup

**Step 1: Run linter**

```bash
npm run lint
```

Fix any lint issues.

**Step 2: Squash or tidy commits if desired, then done**

Feature is complete. Three files changed:
1. `lib/tavily.ts` — `searchAmazon()` + `buildAmazonFallbackUrl()`
2. `app/api/discover/route.ts` — parallel Amazon lookups after Sonnet
3. `components/DiscoveryPanel.tsx` — Amazon links in suggestion list
