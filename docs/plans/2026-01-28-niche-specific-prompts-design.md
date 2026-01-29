# Niche-Specific AI Prompt Templates - Design Document

**Date:** 2026-01-28
**Status:** Approved

## Overview

Enhance the AI research feature to produce richer, niche-appropriate descriptions and pairings by storing prompt templates in the database per niche. This allows each niche to have customized AI prompts and field labels.

## Problem

The current AI prompt produces generic, short descriptions:
> "Smooth, buttery texture with a tangy, clean lactic bite."

Existing manually-curated entries are much richer:
> "Saint André is a decadent triple-cream cheese with a bloomy, edible white rind and a rich, buttery interior. It boasts a velvety texture and a flavor profile that combines the tanginess of the rind with the creamy sweetness of the paste..."

Additionally, the current prompts are cheese-specific (tasting notes, pairing suggestions) but the system is designed for multiple niches where these fields don't apply (e.g., guitar pedals, audio equipment).

## Solution

Store prompt templates and field labels in the `niches` table, allowing:
1. Rich, detailed AI output matching existing quality
2. Niche-appropriate terminology (e.g., "Tasting Notes" vs "Sound & Feel")
3. Optional fields (disable pairings for niches that don't need them)

## Database Schema

### Migration

```sql
ALTER TABLE niches ADD COLUMN description_prompt TEXT;
ALTER TABLE niches ADD COLUMN description_field_label VARCHAR(100) DEFAULT 'Tasting Notes';
ALTER TABLE niches ADD COLUMN pairing_prompt TEXT;
ALTER TABLE niches ADD COLUMN pairing_field_label VARCHAR(100) DEFAULT 'Pairing Suggestions';
```

### Example Data

**Cheese niche:**

| Column | Value |
|--------|-------|
| `description_prompt` | "3-4 sentences covering: (1) visual appearance including rind/exterior, (2) texture when eaten, (3) specific flavor notes and taste progression, (4) aroma characteristics, (5) ideal serving temperature. Write in an engaging, descriptive style for food enthusiasts." |
| `description_field_label` | "Tasting Notes" |
| `pairing_prompt` | "2-3 sentences covering: (1) specific wine or beverage pairings with named varietals, (2) complementary foods like fruits, breads, or accompaniments, (3) serving context. Be specific rather than generic." |
| `pairing_field_label` | "Pairing Suggestions" |

**Future Guitar Pedals niche:**

| Column | Value |
|--------|-------|
| `description_prompt` | "3-4 sentences covering: (1) sound character and tone, (2) control responsiveness, (3) build quality, (4) how it sits in a mix. Write for guitar players." |
| `description_field_label` | "Sound & Feel" |
| `pairing_prompt` | `NULL` |
| `pairing_field_label` | `NULL` |

## Code Changes

### lib/db.ts

Update `Niche` type:

```typescript
export interface Niche {
  id: number;
  name: string;
  display_name: string | null;
  description_prompt: string | null;
  description_field_label: string | null;
  pairing_prompt: string | null;
  pairing_field_label: string | null;
  created_at: Date;
}
```

### lib/anthropic.ts

Update function signature to accept prompts:

```typescript
export async function analyzeProductResearch(
  productName: string,
  niche: string,
  rubrics: { metric_key: string; display_name: string; min_value: number; max_value: number }[],
  searchContent: string,
  prompts: {
    descriptionPrompt: string | null;
    pairingPrompt: string | null;
  }
): Promise<ResearchAnalysis>
```

Construct prompt dynamically based on which prompts are provided.

### app/api/research/route.ts

Fetch niche prompts and pass to analyzer:

```typescript
const niche = niches.find((n) => n.id === nicheId);
// ...
const result = await researchAndRateProduct(
  productName,
  niche.name,
  rubrics,
  {
    descriptionPrompt: niche.description_prompt,
    pairingPrompt: niche.pairing_prompt,
  }
);
```

### Niche Edit Form

Add fields for:
- Description field label (text input)
- Description AI prompt (textarea)
- Enable pairing field (checkbox)
- Pairing field label (text input, shown if enabled)
- Pairing AI prompt (textarea, shown if enabled)

### ProductForm

- Use dynamic labels from niche data
- Conditionally render pairing field only if niche has it enabled

## UI Mockup

### Niche Edit Form

```
┌─────────────────────────────────────────────────────┐
│ Description Field                                    │
├─────────────────────────────────────────────────────┤
│ Field Label: [Tasting Notes_____________]           │
│                                                      │
│ AI Prompt:                                           │
│ ┌─────────────────────────────────────────────────┐ │
│ │ 3-4 sentences covering: (1) visual appearance   │ │
│ │ including rind/exterior, (2) texture when eaten,│ │
│ │ (3) specific flavor notes...                    │ │
│ └─────────────────────────────────────────────────┘ │
├─────────────────────────────────────────────────────┤
│ Pairing Field                                        │
├─────────────────────────────────────────────────────┤
│ ☑ Enable pairing field                              │
│                                                      │
│ Field Label: [Pairing Suggestions_______]           │
│                                                      │
│ AI Prompt:                                           │
│ ┌─────────────────────────────────────────────────┐ │
│ │ 2-3 sentences covering: (1) specific wine or    │ │
│ │ beverage pairings with named varietals...       │ │
│ └─────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────┘
```

## Backward Compatibility

- Default values ensure existing behavior continues
- `description_field_label` defaults to "Tasting Notes"
- `pairing_field_label` defaults to "Pairing Suggestions"
- If prompts are NULL, AI uses generic prompts (current behavior)

## Future Considerations

- Could add more customizable fields per niche (not just description/pairing)
- Could version prompts and track which version generated each product's content
- Could add prompt testing UI to preview AI output before saving
