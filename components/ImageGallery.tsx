"use client";

import { useState, useRef, useCallback } from "react";
import Image from "next/image";

export interface ProductImage {
  url: string;
  publicId: string;
  sort_order: number;
}

interface ImageGalleryProps {
  images: ProductImage[];
  onImagesChange: (images: ProductImage[]) => void;
  folder?: string;
  namePrefix?: string;
  productName?: string;
  disabled?: boolean;
}

export function ImageGallery({
  images,
  onImagesChange,
  folder = "axiomatiq-products",
  namePrefix,
  productName,
  disabled,
}: ImageGalleryProps) {
  const [urlInput, setUrlInput] = useState("");
  const [uploading, setUploading] = useState(false);
  const [findingAuto, setFindingAuto] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleAutoFindImage = async () => {
    if (!productName?.trim()) {
      setError("Enter a product name first to search for images.");
      return;
    }
    setFindingAuto(true);
    setError(null);
    try {
      const response = await fetch("/api/images/auto-find", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productName: productName.trim(),
          nicheSlug: folder,
          maxImages: 1,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Auto image search failed");
      }
      const results = Array.isArray(data.results) ? data.results : [];
      if (results.length > 0) {
        const newImages: ProductImage[] = results.map(
          (r: { url: string; publicId: string }, i: number) => ({
            url: r.url,
            publicId: r.publicId,
            sort_order: images.length + i,
          })
        );
        onImagesChange([...images, ...newImages]);
      } else if (data.message) {
        setError(data.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Auto image search failed");
    } finally {
      setFindingAuto(false);
    }
  };

  const uploadFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      setUploading(true);
      setError(null);

      // Accumulate locally so uploading multiple files never overwrites previous uploads
      let current = [...images];
      const failed: string[] = [];

      try {
        for (const file of files) {
          const formData = new FormData();
          formData.append("file", file);
          formData.append("folder", folder);

          const response = await fetch("/api/cloudinary/upload", {
            method: "POST",
            body: formData,
          });

          if (!response.ok) {
            const data = await response.json().catch(() => ({}));
            failed.push(`${file.name}: ${data.error || "upload failed"}`);
            continue;
          }

          const result = await response.json();
          const newImage: ProductImage = {
            url: result.url,
            publicId: result.publicId || "",
            sort_order: current.length,
          };
          current = [...current, newImage];
          onImagesChange(current);
        }

        if (failed.length > 0) {
          setError(`Some uploads failed: ${failed.join("; ")}`);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Upload failed");
      } finally {
        setUploading(false);
      }
    },
    [images, folder, onImagesChange]
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    uploadFiles(files);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDragOver(false);
      const files = Array.from(e.dataTransfer.files).filter((f) =>
        f.type.startsWith("image/")
      );
      uploadFiles(files);
    },
    [uploadFiles]
  );

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
  };

  const handleFetchUrls = async () => {
    const urls = urlInput
      .split("\n")
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length === 0) return;

    setUploading(true);
    setError(null);

    try {
      const response = await fetch("/api/images/fetch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ urls, folder, namePrefix }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Failed to fetch images");
      }

      const results = Array.isArray(data.results) ? data.results : [];
      const fetchErrors = Array.isArray(data.errors) ? data.errors : [];

      if (results.length > 0) {
        const newImages: ProductImage[] = results.map(
          (r: { url: string; publicId: string }, i: number) => ({
            url: r.url,
            publicId: r.publicId,
            sort_order: images.length + i,
          })
        );
        onImagesChange([...images, ...newImages]);
      }

      if (fetchErrors.length > 0) {
        setError(
          fetchErrors
            .map((e: { url: string; error: string }) => `${e.url}: ${e.error}`)
            .join(" | ")
        );
      } else {
        setUrlInput("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fetch failed");
    } finally {
      setUploading(false);
    }
  };

  const removeImage = async (index: number) => {
    const target = images[index];
    const updated = images
      .filter((_, i) => i !== index)
      .map((img, i) => ({ ...img, sort_order: i }));
    onImagesChange(updated);

    // Best-effort Cloudinary cleanup if we own the publicId
    if (target?.publicId) {
      fetch("/api/cloudinary/upload", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ publicId: target.publicId }),
      }).catch(() => {});
    }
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
            <div key={img.publicId || `${img.url}-${index}`} className="relative group">
              <div className="relative w-24 h-24 bg-gray-100 dark:bg-gray-700 rounded-lg overflow-hidden">
                <Image
                  src={img.url}
                  alt={`Image ${index + 1}`}
                  fill
                  sizes="96px"
                  className="object-contain"
                />
                {index === 0 && (
                  <span className="absolute top-1 left-1 bg-blue-600 text-white text-xs px-1 rounded">
                    Primary
                  </span>
                )}
              </div>
              <div className="absolute -top-2 -right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                {index > 0 && (
                  <button
                    type="button"
                    onClick={() => moveImage(index, -1)}
                    aria-label="Move image left"
                    className="w-5 h-5 bg-gray-800 text-white rounded-full text-xs flex items-center justify-center"
                  >
                    &larr;
                  </button>
                )}
                {index < images.length - 1 && (
                  <button
                    type="button"
                    onClick={() => moveImage(index, 1)}
                    aria-label="Move image right"
                    className="w-5 h-5 bg-gray-800 text-white rounded-full text-xs flex items-center justify-center"
                  >
                    &rarr;
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => removeImage(index)}
                  aria-label="Remove image"
                  className="w-5 h-5 bg-red-600 text-white rounded-full text-xs flex items-center justify-center"
                >
                  &times;
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* File upload drop zone */}
      <div
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        className={`border-2 border-dashed rounded-lg p-6 text-center transition-colors ${
          dragOver
            ? "border-blue-400 bg-blue-50 dark:bg-blue-900/20"
            : "border-gray-300 dark:border-gray-600"
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          onChange={handleFileChange}
          disabled={disabled || uploading}
          className="hidden"
        />
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-2">
          Drag &amp; drop images here, or
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={disabled || uploading || findingAuto}
            className="btn btn-secondary text-sm"
          >
            {uploading ? "Uploading..." : "Choose Files"}
          </button>
          {productName !== undefined && (
            <button
              type="button"
              onClick={handleAutoFindImage}
              disabled={disabled || uploading || findingAuto || !productName.trim()}
              className="btn btn-primary text-sm"
            >
              {findingAuto ? "Finding Image..." : "Find Image Automatically"}
            </button>
          )}
        </div>
        <p className="mt-2 text-xs text-gray-400 dark:text-gray-500">
          PNG, JPG, WEBP up to 10MB (uploads to Cloudinary folder: <code>{folder}</code>)
        </p>
      </div>

      {/* URL paste input */}
      <details className="group">
        <summary className="text-sm font-medium text-gray-600 dark:text-gray-400 cursor-pointer hover:text-gray-900 dark:hover:text-gray-200">
          Or paste HTTPS image URLs
        </summary>
        <div className="mt-2">
          <textarea
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            rows={3}
            placeholder={"https://example.com/image1.jpg\nhttps://example.com/image2.jpg"}
            disabled={disabled || uploading}
            className="w-full"
          />
          <div className="flex items-center gap-3 mt-2">
            <button
              type="button"
              onClick={handleFetchUrls}
              disabled={disabled || uploading || !urlInput.trim()}
              className="btn btn-secondary text-sm"
            >
              {uploading ? "Fetching..." : "Fetch & Upload"}
            </button>
          </div>
        </div>
      </details>

      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
