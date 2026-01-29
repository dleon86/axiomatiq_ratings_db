# Product Type Array with Combo Box UI

**Goal:** Store product types as an array (not comma-separated string), provide a combo box UI for selecting/adding types, and auto-generate types from AI research.

**Context:** Currently `products.type` is a VARCHAR storing values like "Soft, Bloomy-rind". This makes it hard to query, deduplicate, and build a proper dropdown of existing types.

---

## Data Model

### Database Migration

Convert `products.type` from `VARCHAR(100)` to `JSONB` array:

```sql
-- Add new column
ALTER TABLE products ADD COLUMN type_array JSONB DEFAULT '[]';

-- Migrate existing data (parse comma-separated into array)
UPDATE products
SET type_array = CASE
  WHEN type IS NULL OR type = '' THEN '[]'::jsonb
  ELSE (
    SELECT jsonb_agg(trim(value))
    FROM unnest(string_to_array(type, ',')) AS value
    WHERE trim(value) != ''
  )
END;

-- Drop old, rename new
ALTER TABLE products DROP COLUMN type;
ALTER TABLE products RENAME COLUMN type_array TO type;
```

### TypeScript Interface

```typescript
// lib/db.ts
export interface Product {
  // ... existing fields
  type: string[];  // Changed from: string | null
}
```

### New API Endpoint

`GET /api/types?nicheId=1` - Returns unique types for a niche:

```typescript
// app/api/types/route.ts
const types = await sql`
  SELECT DISTINCT jsonb_array_elements_text(type) as type_name
  FROM products
  WHERE niche_id = ${nicheId}
  ORDER BY type_name
`;
return NextResponse.json(types.map(t => t.type_name));
```

Response: `["Bloomy-rind", "Blue", "Fresh", "Hard", "Semi-soft", "Soft", "Washed-rind"]`

---

## AI Research Integration

### Anthropic Prompt Update

Add to `lib/anthropic.ts` prompt instructions:

```
Identify the product type(s) from research. For cheese, common types include:
Soft, Semi-soft, Hard, Blue, Fresh, Bloomy-rind, Washed-rind, Aged, etc.
Return as an array of 1-3 types that best describe this product.
```

### Response Schema Update

```typescript
export interface ResearchAnalysis {
  ratings: Record<string, RatingWithConfidence>;
  summary: string;
  types: string[];  // NEW
  tasting_notes?: string;
  pairing_suggestions?: string;
}
```

JSON schema in prompt:
```json
{
  "ratings": { ... },
  "summary": "...",
  "types": ["Soft", "Bloomy-rind"],
  "tasting_notes": "...",
  "pairing_suggestions": "..."
}
```

---

## UI Design

### TypeComboBox Component

New component: `components/TypeComboBox.tsx`

**Props:**
```typescript
interface TypeComboBoxProps {
  selectedTypes: string[];
  onTypesChange: (types: string[]) => void;
  nicheId: number;
  disabled?: boolean;
}
```

**Behavior:**
- Fetches existing types from `/api/types?nicheId=X` on mount
- Displays selected types as removable chips
- Combo box below allows selecting existing or typing new
- Enter key or dropdown selection adds type as chip
- Prevents duplicates (case-insensitive check)
- × button removes chip

**Visual Layout:**
```
Type
┌─────────────────────────────────────────────┐
│ [Soft ×] [Bloomy-rind ×]                    │
│                                             │
│ ┌─────────────────────────────────────┐     │
│ │ Add type...                       ▼ │     │
│ └─────────────────────────────────────┘     │
└─────────────────────────────────────────────┘
```

Dropdown when open shows filtered list of existing types (excluding already selected).

### ProductForm Integration

Replace current type text input:

```tsx
// Before
<input type="text" value={formData.type} onChange={...} />

// After
<TypeComboBox
  selectedTypes={formData.type}
  onTypesChange={(types) => setFormData(prev => ({ ...prev, type: types }))}
  nicheId={formData.niche_id}
  disabled={loading}
/>
```

### After AI Research

When research completes, merge AI-suggested types:
```typescript
setFormData(prev => ({
  ...prev,
  type: result.types || [],  // Populate from AI
  // ... other fields
}));
```

---

## Files to Modify

| File | Change |
|------|--------|
| `scripts/migrate.ts` | Add `migrateTypeToArray()` function |
| `lib/db.ts` | Update Product interface: `type: string[]` |
| `lib/anthropic.ts` | Add `types` to prompt and ResearchAnalysis interface |
| `lib/research.ts` | Pass through `types` in ResearchResult |
| `app/api/types/route.ts` | **New** - GET endpoint for unique types |
| `app/api/research/route.ts` | Include types in response |
| `app/api/products/route.ts` | Handle array in POST/PUT |
| `app/api/products/[id]/route.ts` | Handle array in PUT |
| `components/TypeComboBox.tsx` | **New** - Combo box + chips component |
| `components/ProductForm.tsx` | Use TypeComboBox, update formData type |

---

## Migration Safety

1. Migration checks if column is already JSONB before running
2. Preserves all existing type data during conversion
3. Empty strings and nulls become empty arrays `[]`
4. Idempotent - safe to run multiple times

---

## Testing Checklist

- [ ] Migration converts existing comma-separated types correctly
- [ ] `/api/types` returns unique types for niche
- [ ] TypeComboBox displays chips for selected types
- [ ] Can add type from dropdown
- [ ] Can type new type and press Enter to add
- [ ] Duplicate types prevented
- [ ] Can remove type with × button
- [ ] AI research populates types automatically
- [ ] Product save persists type array correctly
- [ ] Product edit loads existing types as chips
