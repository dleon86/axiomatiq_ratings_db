"use client";

import { RatingRubric } from "@/lib/db";

interface RatingInputProps {
  rubrics: RatingRubric[];
  values: Record<string, number>;
  onChange: (ratings: Record<string, number>) => void;
  disabled?: boolean;
}

export function RatingInput({ rubrics, values, onChange, disabled }: RatingInputProps) {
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
            <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
              {rubric.display_name}
            </label>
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
