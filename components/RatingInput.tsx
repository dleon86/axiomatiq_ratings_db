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
      {rubrics.map((rubric) => {
        const currentValue = values[rubric.metric_key];
        const isRated = typeof currentValue === "number" && Number.isFinite(currentValue);
        const sliderValue = isRated
          ? currentValue
          : Math.round((rubric.min_value + rubric.max_value) / 2);

        return (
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
              <span
                className={`text-sm font-bold ${
                  isRated
                    ? "text-blue-600 dark:text-blue-400"
                    : "text-gray-400 dark:text-gray-500 font-normal"
                }`}
              >
                {isRated ? `${currentValue} / ${rubric.max_value}` : "Not rated"}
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
              value={sliderValue}
              onChange={(e) => handleChange(rubric.metric_key, parseInt(e.target.value, 10))}
              disabled={disabled}
              className={`w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer dark:bg-gray-700 accent-blue-600 ${
                !isRated ? "opacity-50" : ""
              }`}
            />
            <div className="flex justify-between text-xs text-gray-400">
              <span>{rubric.min_value}</span>
              <span>{rubric.max_value}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
