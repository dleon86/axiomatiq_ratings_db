export interface CheeseGenerationInput {
  name: string;
  type: string[];
  origin: string | null;
}

export interface CheeseGenerationOutput {
  tasting_notes: string;
  pairing_suggestions: string;
  ratings: {
    flavor_intensity: number;
    complexity: number;
    creaminess: number;
    overall_rating: number;
  };
}
