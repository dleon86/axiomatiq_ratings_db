# Product Type Array Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Convert product types from comma-separated string to JSONB array, add combo box UI with chips, and auto-generate types from AI research.

**Architecture:** Database migration converts existing data. New `/api/types` endpoint serves unique types per niche. TypeComboBox component handles chip display and combo box input. AI prompt updated to return types array.

**Tech Stack:** Next.js 15, TypeScript, Neon PostgreSQL (JSONB), Tailwind CSS

---

## Task 1: Database Migration

**Files:**
- Modify: `scripts/migrate.ts`

**Step 1: Add the migration function**

Add this function before `main()` in `scripts/migrate.ts`:

```typescript
async function migrateTypeToArray() {
  console.log("\nMigrating type column to JSONB array...");

  // Check if already migrated (type is JSONB)
  const columnCheck = await sql`
    SELECT data_type FROM information_schema.columns
    WHERE table_name = 'products' AND column_name = 'type'
  `;

  if (columnCheck.length > 0 && columnCheck[0].data_type === 'jsonb') {
    console.log("Type column already JSONB, skipping migration");
    return;
  }

  // Add new JSONB column
  await sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS type_array JSONB DEFAULT '[]'`;

  // Migrate existing comma-separated values to array
  await sql`
    UPDATE products
    SET type_array = CASE
      WHEN type IS NULL OR type = '' THEN '[]'::jsonb
      ELSE (
        SELECT COALESCE(jsonb_agg(trim(value)), '[]'::jsonb)
        FROM unnest(string_to_array(type, ',')) AS value
        WHERE trim(value) != ''
      )
    END
  `;
  console.log("Migrated existing type data to arrays");

  // Drop old column and rename new
  await sql`ALTER TABLE products DROP COLUMN type`;
  await sql`ALTER TABLE products RENAME COLUMN type_array TO type`;
  console.log("Replaced type column with JSONB array");
}
```

**Step 2: Call the function from main()**

Update `main()` to call `migrateTypeToArray()`:

```typescript
async function main() {
  try {
    await createSchema();
    await seedInitialData();
    await migrateExistingData();
    await addNichePromptColumns();
    await migrateTypeToArray();
    console.log("\n=== Migration completed successfully! ===");
    process.exit(0);
  } catch (error) {
    console.error("Migration failed:", error);
    process.exit(1);
  }
}
```

**Step 3: Run migration**

Run: `npm run migrate`

Expected output includes: "Migrated existing type data to arrays" and "Replaced type column with JSONB array"

---

## Task 2: Update TypeScript Types

**Files:**
- Modify: `lib/db.ts`

**Step 1: Update Product interface**

Find the `Product` interface (around line 42-55) and change the type field:

```typescript
export interface Product {
  id: number;
  niche_id: number;
  name: string;
  type: string[];  // Changed from: string | null
  origin: string | null;
  ratings: Record<string, number> | null;
  research_data: ResearchData | null;
  tasting_notes: string | null;
  pairing_suggestions: string | null;
  cloudinary_url: string | null;
  created_at: Date;
  updated_at: Date;
}
```

**Step 2: Verify TypeScript compiles**

Run: `npm run lint`

Expected: Errors about type mismatch in ProductForm (we'll fix in later tasks)

---

## Task 3: Create Types API Endpoint

**Files:**
- Create: `app/api/types/route.ts`

**Step 1: Create the endpoint**

Create new file `app/api/types/route.ts`:

```typescript
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const nicheId = searchParams.get("nicheId");

  if (!nicheId) {
    return NextResponse.json({ error: "nicheId is required" }, { status: 400 });
  }

  try {
    const types = await sql`
      SELECT DISTINCT jsonb_array_elements_text(type) as type_name
      FROM products
      WHERE niche_id = ${parseInt(nicheId)}
        AND type IS NOT NULL
        AND jsonb_array_length(type) > 0
      ORDER BY type_name
    `;

    return NextResponse.json(types.map((t: { type_name: string }) => t.type_name));
  } catch (error) {
    console.error("Error fetching types:", error);
    return NextResponse.json({ error: "Failed to fetch types" }, { status: 500 });
  }
}
```

**Step 2: Verify no lint errors**

Run: `npm run lint`

Expected: No new errors from this file

---

## Task 4: Update Anthropic Client for Types

**Files:**
- Modify: `lib/anthropic.ts`

**Step 1: Add types to ResearchAnalysis interface**

Update the interface (around line 8-13):

```typescript
export interface ResearchAnalysis {
  ratings: Record<string, RatingWithConfidence>;
  summary: string;
  types: string[];  // NEW
  tasting_notes?: string;
  pairing_suggestions?: string;
}
```

**Step 2: Update the JSON schema in the prompt**

Find the `let jsonSchema` section (around line 44-57) and replace with:

```typescript
  let jsonSchema = `{
  "ratings": {
    "metric_key": { "score": 7, "confidence": "high" }
  },
  "summary": "2-3 sentence summary of what the research sources say about this product",
  "types": ["Type1", "Type2"],
  "tasting_notes": "${descriptionPrompt}"`;

  if (includePairings) {
    jsonSchema += `,
  "pairing_suggestions": "${pairingPrompt}"`;
  }

  jsonSchema += `
}`;
```

**Step 3: Add types instruction to the prompt**

Find the prompt template (around line 59-74) and update to include types guidance. Replace the entire prompt with:

```typescript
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

Also identify the product type(s). For cheese, common types include: Soft, Semi-soft, Semi-hard, Hard, Blue, Fresh, Bloomy-rind, Washed-rind, Aged, Smoked, etc. Return 1-3 types that best describe this product.

Return ONLY valid JSON (no markdown, no explanation):
${jsonSchema}`;
```

**Step 4: Verify TypeScript compiles**

Run: `npm run lint`

Expected: No errors

---

## Task 5: Update Product API Routes

**Files:**
- Modify: `app/api/products/route.ts`
- Modify: `app/api/products/[id]/route.ts`

**Step 1: Update POST in route.ts**

Find the INSERT query (around line 65-69) and update to handle array:

```typescript
    // Insert product
    const result = await sql`
      INSERT INTO products (niche_id, name, type, origin, ratings, tasting_notes, pairing_suggestions, cloudinary_url)
      VALUES (
        ${niche_id},
        ${name},
        ${JSON.stringify(type || [])},
        ${origin || null},
        ${JSON.stringify(ratings || {})},
        ${tasting_notes || null},
        ${pairing_suggestions || null},
        ${cloudinary_url || null}
      )
      RETURNING id
    `;
```

**Step 2: Update PUT in [id]/route.ts**

Find the UPDATE query (around line 75-88) and update to handle array:

```typescript
    // Update product
    await sql`
      UPDATE products
      SET
        niche_id = ${niche_id},
        name = ${name},
        type = ${JSON.stringify(type || [])},
        origin = ${origin || null},
        ratings = ${JSON.stringify(ratings || {})},
        tasting_notes = ${tasting_notes || null},
        pairing_suggestions = ${pairing_suggestions || null},
        cloudinary_url = ${cloudinary_url || null},
        updated_at = NOW()
      WHERE id = ${productId}
    `;
```

**Step 3: Verify no lint errors**

Run: `npm run lint`

Expected: No errors

---

## Task 6: Create TypeComboBox Component

**Files:**
- Create: `components/TypeComboBox.tsx`

**Step 1: Create the component**

Create new file `components/TypeComboBox.tsx`:

```typescript
"use client";

import { useState, useEffect, useRef } from "react";

interface TypeComboBoxProps {
  selectedTypes: string[];
  onTypesChange: (types: string[]) => void;
  nicheId: number;
  disabled?: boolean;
}

export function TypeComboBox({
  selectedTypes,
  onTypesChange,
  nicheId,
  disabled = false,
}: TypeComboBoxProps) {
  const [availableTypes, setAvailableTypes] = useState<string[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Fetch existing types for this niche
  useEffect(() => {
    if (nicheId) {
      fetch(`/api/types?nicheId=${nicheId}`)
        .then((res) => res.json())
        .then((data) => {
          if (Array.isArray(data)) {
            setAvailableTypes(data);
          }
        })
        .catch(console.error);
    }
  }, [nicheId]);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node) &&
        !inputRef.current?.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const filteredTypes = availableTypes.filter(
    (type) =>
      !selectedTypes.some((t) => t.toLowerCase() === type.toLowerCase()) &&
      type.toLowerCase().includes(inputValue.toLowerCase())
  );

  const addType = (type: string) => {
    const trimmed = type.trim();
    if (
      trimmed &&
      !selectedTypes.some((t) => t.toLowerCase() === trimmed.toLowerCase())
    ) {
      onTypesChange([...selectedTypes, trimmed]);
    }
    setInputValue("");
    setIsOpen(false);
    inputRef.current?.focus();
  };

  const removeType = (type: string) => {
    onTypesChange(selectedTypes.filter((t) => t !== type));
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (inputValue.trim()) {
        addType(inputValue);
      }
    } else if (e.key === "Escape") {
      setIsOpen(false);
    }
  };

  return (
    <div className="space-y-2">
      {/* Selected types as chips */}
      {selectedTypes.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {selectedTypes.map((type) => (
            <span
              key={type}
              className="inline-flex items-center gap-1 px-2 py-1 bg-blue-100 dark:bg-blue-900 text-blue-800 dark:text-blue-200 rounded-md text-sm"
            >
              {type}
              {!disabled && (
                <button
                  type="button"
                  onClick={() => removeType(type)}
                  className="hover:text-blue-600 dark:hover:text-blue-400"
                >
                  <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {/* Combo box input */}
      <div className="relative">
        <input
          ref={inputRef}
          type="text"
          value={inputValue}
          onChange={(e) => {
            setInputValue(e.target.value);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder="Add type..."
          disabled={disabled}
          className="w-full"
        />

        {/* Dropdown */}
        {isOpen && filteredTypes.length > 0 && !disabled && (
          <div
            ref={dropdownRef}
            className="absolute z-10 w-full mt-1 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-md shadow-lg max-h-48 overflow-auto"
          >
            {filteredTypes.map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => addType(type)}
                className="w-full px-3 py-2 text-left hover:bg-gray-100 dark:hover:bg-gray-700 text-sm"
              >
                {type}
              </button>
            ))}
          </div>
        )}
      </div>

      <p className="text-xs text-gray-400">
        Select from existing types or type a new one and press Enter
      </p>
    </div>
  );
}
```

**Step 2: Verify no lint errors**

Run: `npm run lint`

Expected: No errors

---

## Task 7: Update ProductForm

**Files:**
- Modify: `components/ProductForm.tsx`

**Step 1: Add import for TypeComboBox**

Add to the imports at the top (around line 9):

```typescript
import { TypeComboBox } from "./TypeComboBox";
```

**Step 2: Update formData state type**

Find the formData useState (around line 42-51) and change the type field:

```typescript
  const [formData, setFormData] = useState({
    niche_id: product?.niche_id || initialNicheId || (niches[0]?.id ?? 0),
    name: product?.name || "",
    type: product?.type || [],  // Changed from string to array
    origin: product?.origin || "",
    tasting_notes: product?.tasting_notes || "",
    pairing_suggestions: product?.pairing_suggestions || "",
    cloudinary_url: product?.cloudinary_url || "",
    ratings: (product?.ratings || {}) as Record<string, number>,
  });
```

**Step 3: Update handleResearchComplete**

Find the handleResearchComplete function (around line 114-135) and add types handling:

```typescript
  const handleResearchComplete = (result: {
    ratings: Record<string, { score: number; confidence: ConfidenceLevel }>;
    types?: string[];  // NEW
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
      type: result.types || prev.type,  // NEW: populate types from AI
      tasting_notes: prev.tasting_notes || result.tasting_notes,
      pairing_suggestions: prev.pairing_suggestions || result.pairing_suggestions,
    }));
    setRatingConfidence(confidence);
  };
```

**Step 4: Replace Type input with TypeComboBox**

Find the Type input section (around line 226-235) and replace:

```typescript
          <div>
            <label>Type</label>
            <TypeComboBox
              selectedTypes={formData.type}
              onTypesChange={(types) => setFormData(prev => ({ ...prev, type: types }))}
              nicheId={formData.niche_id}
              disabled={loading}
            />
          </div>
```

**Step 5: Verify no lint errors**

Run: `npm run lint`

Expected: No errors

---

## Task 8: Update ResearchPanel Types

**Files:**
- Modify: `components/ResearchPanel.tsx`

**Step 1: Check current ResearchPanel props**

First, read the file to understand the current interface.

**Step 2: Update onResearchComplete prop type**

If the ResearchPanel has typed props, update to include `types?:string[]` in the result callback.

Find the onResearchComplete prop type and add types:

```typescript
onResearchComplete: (result: {
  ratings: Record<string, { score: number; confidence: string }>;
  types?: string[];  // ADD THIS
  tasting_notes: string;
  pairing_suggestions: string;
}) => void;
```

**Step 3: Pass types through from API response**

In the fetch handler that calls onResearchComplete, ensure types are passed through:

```typescript
onResearchComplete({
  ratings: data.ratings,
  types: data.types,  // ADD THIS
  tasting_notes: data.tasting_notes || "",
  pairing_suggestions: data.pairing_suggestions || "",
});
```

**Step 4: Verify no lint errors**

Run: `npm run lint`

Expected: No errors

---

## Task 9: Run Migration and Test

**Step 1: Run the migration**

Run: `npm run migrate`

Expected: "Migrated existing type data to arrays" and "Replaced type column with JSONB array"

**Step 2: Start dev server**

Run: `npm run dev`

Expected: Server starts without errors on localhost:3000

**Step 3: Manual testing checklist**

1. Go to http://localhost:3000/products
2. Edit an existing cheese product
3. Verify existing types appear as chips (converted from comma-separated)
4. Verify dropdown shows other types from the niche
5. Add a new type by selecting from dropdown
6. Add a custom type by typing and pressing Enter
7. Remove a type by clicking ×
8. Save product, verify types persist
9. Create new product, use Research button
10. Verify AI-generated types appear as chips

---

## Task 10: Commit Changes

**Step 1: Stage all files**

```bash
git add scripts/migrate.ts lib/db.ts lib/anthropic.ts
git add app/api/types/route.ts app/api/products/route.ts app/api/products/[id]/route.ts
git add components/TypeComboBox.tsx components/ProductForm.tsx components/ResearchPanel.tsx
```

**Step 2: Commit**

```bash
git commit -m "feat: convert product types to array with combo box UI

- Migrate type column from VARCHAR to JSONB array
- Add /api/types endpoint for fetching unique types per niche
- Create TypeComboBox component with chips and dropdown
- Update AI research to auto-generate product types
- Update ProductForm to use TypeComboBox

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Summary

| Task | Files | Description |
|------|-------|-------------|
| 1 | `scripts/migrate.ts` | Add migration to convert type to JSONB array |
| 2 | `lib/db.ts` | Update Product interface: `type: string[]` |
| 3 | `app/api/types/route.ts` | **New** - GET endpoint for unique types |
| 4 | `lib/anthropic.ts` | Add `types` to prompt and response |
| 5 | `app/api/products/*.ts` | Handle array in POST/PUT |
| 6 | `components/TypeComboBox.tsx` | **New** - Combo box + chips component |
| 7 | `components/ProductForm.tsx` | Use TypeComboBox, handle types array |
| 8 | `components/ResearchPanel.tsx` | Pass types through from API |
| 9 | Manual testing | Verify full flow works |
| 10 | Git commit | Commit all changes |
