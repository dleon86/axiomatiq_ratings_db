"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import Image from "next/image";

export interface ProductImage {
  url: string;
  publicId: string;
  sort_order: number;
}

interface CandidateImage {
  url: string;
  description?: string;
  source: "amazon" | "web";
  relevanceScore: number;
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
  const [suggestPicker, setSuggestPicker] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Ordered Multi-Select Image Picker Modal State
  const [pickerOpen, setPickerOpen] = useState(false);
  const [searchingCandidates, setSearchingCandidates] = useState(false);
  const [candidates, setCandidates] = useState<CandidateImage[]>([]);
  const [brokenUrls, setBrokenUrls] = useState<Set<string>>(new Set());
  const [selectedQueue, setSelectedQueue] = useState<string[]>([]);
  const [expandedDescUrls, setExpandedDescUrls] = useState<Set<string>>(new Set());
  const [prependSelected, setPrependSelected] = useState(false);
  const [uploadingSelected, setUploadingSelected] = useState(false);

  useEffect(() => {
    if (!pickerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !uploadingSelected) {
        setPickerOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pickerOpen, uploadingSelected]);

  const openImagePicker = async () => {
    if (!productName?.trim()) {
      setError("Enter a product name first to search for images.");
      return;
    }
    setPickerOpen(true);
    setSearchingCandidates(true);
    setCandidates([]);
    setBrokenUrls(new Set());
    setSelectedQueue([]);
    setPrependSelected(images.length === 0);
    setError(null);
    setSuggestPicker(false);

    try {
      const response = await fetch("/api/images/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productName: productName.trim(),
          nicheSlug: folder,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Image search failed");
      }
      setCandidates(Array.isArray(data.candidates) ? data.candidates : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Image search failed");
    } finally {
      setSearchingCandidates(false);
    }
  };

  const toggleCandidateInQueue = (url: string) => {
    setSelectedQueue((prev) => {
      const idx = prev.indexOf(url);
      if (idx >= 0) {
        // Deselecting shifts all subsequent items up the queue automatically
        return prev.filter((item) => item !== url);
      }
      if (prev.length >= 10) return prev;
      return [...prev, url];
    });
  };

  const handleUploadSelectedQueue = async () => {
    if (selectedQueue.length === 0) return;
    setUploadingSelected(true);
    setError(null);

    try {
      const response = await fetch("/api/images/fetch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          urls: selectedQueue,
          folder,
          namePrefix,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Failed to upload selected images");
      }

      const results = Array.isArray(data.results) ? data.results : [];
      const fetchErrors = Array.isArray(data.errors) ? data.errors : [];

      if (results.length > 0) {
        const uploadedImgs: ProductImage[] = results.map(
          (r: { url: string; publicId: string }, i: number) => ({
            url: r.url,
            publicId: r.publicId,
            sort_order: i,
          })
        );

        const merged = prependSelected
          ? [...uploadedImgs, ...images]
          : [...images, ...uploadedImgs];

        onImagesChange(merged.map((img, i) => ({ ...img, sort_order: i })));
        setPickerOpen(false);
      }

      if (fetchErrors.length > 0) {
        setError(
          `Some selected images couldn't be downloaded (${fetchErrors.length}/${selectedQueue.length}). Try picking different candidates or uploading a file.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploadingSelected(false);
    }
  };

  const handleAutoFindImage = async () => {
    if (!productName?.trim()) {
      setError("Enter a product name first to search for images.");
      return;
    }
    setFindingAuto(true);
    setError(null);
    setSuggestPicker(false);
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
      } else {
        setError(
          data.message ||
            "Couldn't confidently auto-pick an image. Open the Image Picker to choose manually."
        );
        setSuggestPicker(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Auto image search failed");
      setSuggestPicker(true);
    } finally {
      setFindingAuto(false);
    }
  };

  const uploadFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      setUploading(true);
      setError(null);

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

  const visibleCandidates = candidates.filter((c) => !brokenUrls.has(c.url));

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
              <div className="absolute -top-2 -right-2 flex gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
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

      {/* File upload drop zone + Auto-Fetch & Visual Picker */}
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
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-3">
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
            <>
              <button
                type="button"
                onClick={handleAutoFindImage}
                disabled={disabled || uploading || findingAuto || !productName.trim()}
                className="btn btn-secondary text-sm"
              >
                {findingAuto ? "Finding Best..." : "Auto-Pick Best Image"}
              </button>
              <button
                type="button"
                onClick={openImagePicker}
                disabled={disabled || uploading || findingAuto || !productName.trim()}
                className="btn btn-primary text-sm"
              >
                Browse &amp; Pick Images
              </button>
            </>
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

      {error && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-red-600 dark:text-red-400">
          <span>{error}</span>
          {suggestPicker && productName?.trim() && (
            <button
              type="button"
              onClick={openImagePicker}
              className="text-xs font-medium px-2.5 py-1 rounded bg-blue-600 text-white hover:bg-blue-700"
            >
              Open Image Picker
            </button>
          )}
        </div>
      )}

      {/* Ordered Multi-Select Image Picker Modal */}
      {pickerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-6"
          onClick={() => !uploadingSelected && setPickerOpen(false)}
        >
          <div
            className="bg-white dark:bg-gray-900 rounded-xl shadow-2xl border border-gray-200 dark:border-gray-700 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-gray-200 dark:border-gray-700 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                  Pick Product Images · {productName}
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  Click images in order of preference. <strong>#1</strong> becomes the main image—deselecting any photo shifts the rest up the queue automatically.
                </p>
              </div>
              <button
                type="button"
                disabled={uploadingSelected}
                onClick={() => setPickerOpen(false)}
                aria-label="Close image picker"
                className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 text-xl leading-none px-1"
              >
                &times;
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-5">
              {searchingCandidates ? (
                <div className="py-16 text-center text-sm text-gray-500 dark:text-gray-400">
                  Searching Amazon &amp; web for product images...
                </div>
              ) : visibleCandidates.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <p className="text-sm text-gray-600 dark:text-gray-300">
                    No usable preview images were returned for &ldquo;{productName}&rdquo;.
                  </p>
                  <p className="text-xs text-gray-400">
                    Try uploading a file directly or pasting an HTTPS image URL.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                  {visibleCandidates.map((candidate) => {
                    const queueIndex = selectedQueue.indexOf(candidate.url);
                    const isSelected = queueIndex >= 0;
                    const isDescExpanded = expandedDescUrls.has(candidate.url);

                    return (
                      <div
                        key={candidate.url}
                        className={`relative rounded-lg border-2 overflow-hidden text-left transition-all flex flex-col bg-gray-50 dark:bg-gray-800 ${
                          isSelected
                            ? queueIndex === 0
                              ? "border-blue-600 ring-2 ring-blue-500/40"
                              : "border-emerald-500 ring-2 ring-emerald-500/30"
                            : "border-gray-200 dark:border-gray-700 hover:border-blue-400"
                        }`}
                      >
                        <button
                          type="button"
                          disabled={uploadingSelected}
                          onClick={() => toggleCandidateInQueue(candidate.url)}
                          title={candidate.description || productName || "Select image"}
                          className="relative w-full aspect-square bg-white dark:bg-gray-900 flex items-center justify-center overflow-hidden focus:outline-none"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={candidate.url}
                            alt={candidate.description || productName || "Candidate"}
                            className="w-full h-full object-contain p-1.5"
                            loading="lazy"
                            onError={() =>
                              setBrokenUrls((prev) => new Set(prev).add(candidate.url))
                            }
                          />

                          {/* Source Badge */}
                          <span
                            className={`absolute bottom-1.5 left-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                              candidate.source === "amazon"
                                ? "bg-orange-600/90 text-white"
                                : "bg-gray-900/75 text-white"
                            }`}
                          >
                            {candidate.source === "amazon" ? "Amazon" : "Web"}
                          </span>

                          {/* Ordered Queue Badge */}
                          {isSelected ? (
                            <span
                              className={`absolute top-1.5 right-1.5 text-xs font-bold px-2 py-0.5 rounded-full shadow ${
                                queueIndex === 0
                                  ? "bg-blue-600 text-white"
                                  : "bg-emerald-600 text-white"
                              }`}
                            >
                              {queueIndex === 0 ? "1 · Main" : `#${queueIndex + 1}`}
                            </span>
                          ) : (
                            <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full border-2 border-white/80 bg-black/25" />
                          )}
                        </button>

                        {candidate.description && (
                          <div
                            title={candidate.description}
                            className="p-2 border-t border-gray-200/70 dark:border-gray-700/70 flex flex-col gap-1"
                          >
                            <p
                              className={`text-[11px] text-gray-600 dark:text-gray-300 leading-snug ${
                                isDescExpanded
                                  ? "max-h-36 overflow-y-auto pr-1"
                                  : "line-clamp-2"
                              }`}
                            >
                              {candidate.description}
                            </p>
                            {candidate.description.length > 70 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setExpandedDescUrls((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(candidate.url)) next.delete(candidate.url);
                                    else next.add(candidate.url);
                                    return next;
                                  });
                                }}
                                className="self-start text-[10px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                              >
                                {isDescExpanded ? "Show less" : "Read more"}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Modal Footer with Live Queue Strip */}
            <div className="px-5 py-3.5 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 space-y-2.5">
              {selectedQueue.length > 0 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  <span className="text-xs font-medium text-gray-500 dark:text-gray-400 shrink-0">
                    Queue:
                  </span>
                  {selectedQueue.map((url, idx) => (
                    <button
                      key={url}
                      type="button"
                      disabled={uploadingSelected}
                      onClick={() => toggleCandidateInQueue(url)}
                      title="Click to remove from queue"
                      className="relative shrink-0 w-10 h-10 rounded border border-gray-300 dark:border-gray-600 overflow-hidden bg-white"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={url} alt={`Queue ${idx + 1}`} className="w-full h-full object-contain" />
                      <span
                        className={`absolute top-0 left-0 text-[9px] font-bold px-1 rounded-br ${
                          idx === 0 ? "bg-blue-600 text-white" : "bg-emerald-600 text-white"
                        }`}
                      >
                        {idx + 1}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  {images.length > 0 && (
                    <label className="flex items-center gap-1.5 text-xs text-gray-700 dark:text-gray-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={prependSelected}
                        onChange={(e) => setPrependSelected(e.target.checked)}
                        disabled={uploadingSelected}
                      />
                      Set #1 as new Primary image
                    </label>
                  )}
                  {selectedQueue.length > 0 && (
                    <button
                      type="button"
                      disabled={uploadingSelected}
                      onClick={() => setSelectedQueue([])}
                      className="text-xs text-gray-500 hover:text-red-500 underline"
                    >
                      Clear selection
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    disabled={uploadingSelected}
                    onClick={() => setPickerOpen(false)}
                    className="btn btn-secondary text-sm"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={uploadingSelected || selectedQueue.length === 0}
                    onClick={handleUploadSelectedQueue}
                    className="btn btn-primary text-sm"
                  >
                    {uploadingSelected
                      ? `Uploading ${selectedQueue.length}...`
                      : `Upload Selected (${selectedQueue.length})`}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
