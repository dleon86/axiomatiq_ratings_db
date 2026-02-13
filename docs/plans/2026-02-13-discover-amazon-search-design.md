# Discover Amazon Search — Design

## Problem

After the discover step suggests products via Claude Sonnet, the user must manually search Amazon to verify each product exists there before committing to the research pipeline. This adds friction and wasted time on products that may not be available on Amazon.

## Solution

Add automatic Amazon URL lookup to the discover step. After Sonnet returns product suggestions, run parallel Tavily searches targeting `site:amazon.com` for each product. Display Amazon links inline with each suggestion so the user can quickly verify availability before selecting products for research.

## Approach

**Primary:** Dedicated Tavily `site:amazon.com` search per suggestion
**Fallback:** Constructed Amazon search URL (`/s?k=...&tag=axiomatiq-20`) when no direct product page is found

## Design

### Pipeline Change

```
Current:  User query → Claude Sonnet → suggestions displayed
New:      User query → Claude Sonnet → parallel Amazon searches → suggestions + Amazon links displayed
```

### 1. Tavily Amazon Search (`lib/tavily.ts`)

New function `searchAmazon(productName: string)`:
- Query: `site:amazon.com "${productName}"`
- `search_depth: "basic"`, `max_results: 3`
- Scan results for URLs containing `/dp/` or `/gp/product/` (product page patterns)
- Return first matching URL or `null`
- On failure/timeout: return `null` silently (best-effort)

### 2. Discover API (`/api/discover/route.ts`)

After Sonnet returns suggestions:
- Fire `searchAmazon()` for all suggestions in parallel via `Promise.allSettled`
- Attach `amazonUrl` to each suggestion:
  - Direct product URL if found
  - Fallback: `https://www.amazon.com/s?k=${encodeURIComponent(name)}&tag=axiomatiq-20`
- Attach `amazonUrlDirect: boolean` flag to distinguish direct links from fallbacks

### 3. Discovery Panel UI (`components/DiscoveryPanel.tsx`)

In the suggestion list (Step 1):
- Show clickable "Amazon" link (new tab) next to each product checkbox
- Direct link: normal style
- Fallback search link: muted/italic "Search Amazon" to indicate it's not a confirmed match
- Brief loading indicator while Amazon searches complete

### Latency

- Sonnet call: ~3-5s (unchanged)
- Parallel Amazon searches: ~1-2s (added after Sonnet returns)
- Total discover time increase: ~1-2 seconds

### What This Does NOT Do

- No database changes — Amazon URLs are display-only in the discover UI
- No changes to the research step (Step 2) or product save step (Step 3)
- No listing creation — the user manually adds affiliate URLs after verification

## PAAPI Migration Path

When Amazon PAAPI access is restored, replace `searchAmazon()` Tavily calls with `lookupAsin()` calls for verified product data. The pipeline slot remains the same.

## Files Changed

1. `lib/tavily.ts` — new `searchAmazon()` function
2. `app/api/discover/route.ts` — parallel Amazon lookups after Sonnet
3. `components/DiscoveryPanel.tsx` — Amazon links in suggestion list
