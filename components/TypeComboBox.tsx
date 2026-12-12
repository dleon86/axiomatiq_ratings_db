"use client";

import { useState, useEffect, useRef } from "react";
import { canonicalTypeKey, formatCanonicalType } from "@/lib/types";

interface TypeComboBoxProps {
  selectedTypes: string[];
  onTypesChange: (types: string[]) => void;
  nicheId: number;
  disabled?: boolean;
}

export function TypeComboBox({
  selectedTypes: selectedTypesProp,
  onTypesChange,
  nicheId,
  disabled = false,
}: TypeComboBoxProps) {
  // Defensive: ensure selectedTypes is always an array
  const selectedTypes = Array.isArray(selectedTypesProp) ? selectedTypesProp : [];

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

  const normalizedInput = canonicalTypeKey(inputValue);
  const filteredTypes = availableTypes.filter(
    (type) =>
      !selectedTypes.some((t) => canonicalTypeKey(t) === canonicalTypeKey(type)) &&
      canonicalTypeKey(type).includes(normalizedInput)
  );

  const addType = (type: string) => {
    const formatted = formatCanonicalType(type);
    const key = canonicalTypeKey(formatted);
    if (formatted && !selectedTypes.some((t) => canonicalTypeKey(t) === key)) {
      const existingMatch = availableTypes.find((t) => canonicalTypeKey(t) === key);
      onTypesChange([...selectedTypes, existingMatch || formatted]);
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
