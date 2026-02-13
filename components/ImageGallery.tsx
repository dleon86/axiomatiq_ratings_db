"use client";

import { useState } from "react";
import Image from "next/image";

export interface ProductImage {
  url: string;
  publicId: string;
  sort_order: number;
}

interface ImageGalleryProps {
  images: ProductImage[];
  onImagesChange: (images: ProductImage[]) => void;
  disabled?: boolean;
}

export function ImageGallery({ images, onImagesChange, disabled }: ImageGalleryProps) {
  const [urlInput, setUrlInput] = useState("");
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFetchUrls = async () => {
    const urls = urlInput.split("\n").map(u => u.trim()).filter(Boolean);
    if (urls.length === 0) return;

    setFetching(true);
    setError(null);

    try {
      const response = await fetch("/api/images/fetch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ urls }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to fetch images");
      }

      const { results } = await response.json();
      const newImages: ProductImage[] = results.map(
        (r: { url: string; publicId: string }, i: number) => ({
          url: r.url,
          publicId: r.publicId,
          sort_order: images.length + i,
        })
      );

      onImagesChange([...images, ...newImages]);
      setUrlInput("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fetch failed");
    } finally {
      setFetching(false);
    }
  };

  const removeImage = (index: number) => {
    const updated = images.filter((_, i) => i !== index)
      .map((img, i) => ({ ...img, sort_order: i }));
    onImagesChange(updated);
  };

  const moveImage = (index: number, direction: -1 | 1) => {
    const newIndex = index + direction;
    if (newIndex < 0 || newIndex >= images.length) return;
    const updated = [...images];
    [updated[index], updated[newIndex]] = [updated[newIndex], updated[index]];
    onImagesChange(updated.map((img, i) => ({ ...img, sort_order: i })));
  };

  return (
    <div className="space-y-4">
      {/* Thumbnail strip */}
      {images.length > 0 && (
        <div className="flex flex-wrap gap-3">
          {images.map((img, index) => (
            <div key={img.publicId || index} className="relative group">
              <div className="relative w-24 h-24 bg-gray-100 dark:bg-gray-700 rounded-lg overflow-hidden">
                <Image src={img.url} alt={`Image ${index + 1}`} fill className="object-cover" />
                {index === 0 && (
                  <span className="absolute top-1 left-1 bg-blue-600 text-white text-xs px-1 rounded">
                    Primary
                  </span>
                )}
              </div>
              <div className="absolute -top-2 -right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                {index > 0 && (
                  <button type="button" onClick={() => moveImage(index, -1)}
                    className="w-5 h-5 bg-gray-800 text-white rounded-full text-xs flex items-center justify-center">
                    &larr;
                  </button>
                )}
                {index < images.length - 1 && (
                  <button type="button" onClick={() => moveImage(index, 1)}
                    className="w-5 h-5 bg-gray-800 text-white rounded-full text-xs flex items-center justify-center">
                    &rarr;
                  </button>
                )}
                <button type="button" onClick={() => removeImage(index)}
                  className="w-5 h-5 bg-red-600 text-white rounded-full text-xs flex items-center justify-center">
                  &times;
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* URL paste input */}
      <div>
        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Paste Image URLs (one per line)
        </label>
        <textarea
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          rows={3}
          placeholder={"https://example.com/image1.jpg\nhttps://example.com/image2.jpg"}
          disabled={disabled || fetching}
          className="w-full"
        />
        <div className="flex items-center gap-3 mt-2">
          <button
            type="button"
            onClick={handleFetchUrls}
            disabled={disabled || fetching || !urlInput.trim()}
            className="btn btn-secondary text-sm"
          >
            {fetching ? "Fetching..." : "Fetch & Upload"}
          </button>
          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        </div>
      </div>
    </div>
  );
}
