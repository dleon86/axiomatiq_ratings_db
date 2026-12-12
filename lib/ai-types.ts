export interface CheeseGenerationInput {
  name: string;
  type: string[];
  origin: string | null;
}

export interface CheeseGenerationOutput {
  tasting_notes: string;
  pairing_suggestions: string;
  ratings: Record<string, number>;
}

export interface ContentGenerationInput {
  name: string;
  type: string[];
  origin: string | null;
  nicheName: string;
  nicheSlug: string;
  descriptionPrompt: string | null;
  pairingPrompt: string | null;
  rubrics: Array<{
    metric_key: string;
    display_name: string;
    description: string | null;
    min_value: number;
    max_value: number;
  }>;
}

export interface ContentGenerationOutput {
  tasting_notes: string;
  pairing_suggestions: string;
  ratings: Record<string, number>;
}
