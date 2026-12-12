"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Rubric {
  metric_key: string;
  display_name: string;
  description: string;
  min_value: number;
  max_value: number;
}

interface TrustedSource {
  domain: string;
  priority: number;
}

export default function NewNichePage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [formData, setFormData] = useState({
    name: "",
    slug: "",
    display_name: "",
    description_field_label: "Tasting Notes",
    description_prompt: "",
    pairing_field_label: "Pairing Suggestions",
    pairing_prompt: "",
  });

  const [rubrics, setRubrics] = useState<Rubric[]>([
    { metric_key: "overall_rating", display_name: "Overall Rating", description: "Overall quality assessment", min_value: 1, max_value: 10 },
  ]);

  const [trustedSources, setTrustedSources] = useState<TrustedSource[]>([]);

  const generateSlug = (name: string) =>
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

  const handleNameChange = (name: string) => {
    setFormData({ ...formData, name, slug: generateSlug(name) });
  };

  const addRubric = () => {
    setRubrics([
      ...rubrics,
      { metric_key: "", display_name: "", description: "", min_value: 1, max_value: 10 },
    ]);
  };

  const removeRubric = (index: number) => {
    setRubrics(rubrics.filter((_, i) => i !== index));
  };

  const updateRubric = (index: number, field: keyof Rubric, value: string | number) => {
    const updated = [...rubrics];
    updated[index] = { ...updated[index], [field]: value };
    if (field === "display_name" && typeof value === "string") {
      updated[index].metric_key = value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_|_$/g, "");
    }
    setRubrics(updated);
  };

  const addSource = () => {
    setTrustedSources([...trustedSources, { domain: "", priority: trustedSources.length + 1 }]);
  };

  const removeSource = (index: number) => {
    setTrustedSources(trustedSources.filter((_, i) => i !== index));
  };

  const updateSource = (index: number, field: keyof TrustedSource, value: string | number) => {
    const updated = [...trustedSources];
    updated[index] = { ...updated[index], [field]: value };
    setTrustedSources(updated);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const nicheResponse = await fetch("/api/niches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formData),
      });

      if (!nicheResponse.ok) {
        const data = await nicheResponse.json().catch(() => ({}));
        throw new Error(data.error || "Failed to create niche");
      }

      const { id: nicheId } = await nicheResponse.json();
      const validRubrics = rubrics.filter((r) => r.metric_key && r.display_name);
      const validSources = trustedSources.filter((s) => s.domain.trim());

      if (validRubrics.length > 0 || validSources.length > 0) {
        const putRes = await fetch(`/api/niches/${nicheId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...formData,
            rubrics: validRubrics,
            trusted_sources: validSources,
          }),
        });
        if (!putRes.ok) {
          const data = await putRes.json().catch(() => ({}));
          throw new Error(data.error || "Niche created, but failed to save rubrics/sources");
        }
      }

      router.push("/niches");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Create Niche</h1>

      <form onSubmit={handleSubmit} className="space-y-8">
        {error && (
          <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
            <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          </div>
        )}

        <div className="card">
          <h2 className="text-lg font-semibold mb-4">Basic Information</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label>Name</label>
              <input
                type="text"
                value={formData.name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="e.g., cheese"
                required
                disabled={loading}
              />
            </div>
            <div>
              <label>Slug</label>
              <input
                type="text"
                value={formData.slug}
                onChange={(e) => setFormData({ ...formData, slug: e.target.value })}
                placeholder="e.g., cheese"
                required
                disabled={loading}
              />
            </div>
            <div className="md:col-span-2">
              <label>Display Name</label>
              <input
                type="text"
                value={formData.display_name}
                onChange={(e) => setFormData({ ...formData, display_name: e.target.value })}
                placeholder="e.g., Artisan Cheeses"
                disabled={loading}
              />
            </div>
          </div>
        </div>

        <div className="card">
          <h2 className="text-lg font-semibold mb-4">AI Prompt Templates &amp; Field Labels</h2>
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label>Primary Notes Label</label>
                <input
                  type="text"
                  value={formData.description_field_label}
                  onChange={(e) =>
                    setFormData({ ...formData, description_field_label: e.target.value })
                  }
                  disabled={loading}
                />
              </div>
              <div>
                <label>Secondary Notes Label</label>
                <input
                  type="text"
                  value={formData.pairing_field_label}
                  onChange={(e) =>
                    setFormData({ ...formData, pairing_field_label: e.target.value })
                  }
                  disabled={loading}
                />
              </div>
            </div>
            <div>
              <label>Primary Notes AI Prompt</label>
              <textarea
                rows={3}
                value={formData.description_prompt}
                onChange={(e) => setFormData({ ...formData, description_prompt: e.target.value })}
                disabled={loading}
              />
            </div>
            <div>
              <label>Secondary Notes AI Prompt</label>
              <textarea
                rows={3}
                value={formData.pairing_prompt}
                onChange={(e) => setFormData({ ...formData, pairing_prompt: e.target.value })}
                disabled={loading}
              />
            </div>
          </div>
        </div>

        <div className="card">
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-lg font-semibold">Rating Rubrics</h2>
            <button type="button" onClick={addRubric} className="btn btn-secondary text-sm">
              + Add Metric
            </button>
          </div>
          <div className="space-y-4">
            {rubrics.map((rubric, index) => (
              <div key={index} className="border dark:border-gray-700 rounded-lg p-4 relative">
                <button
                  type="button"
                  onClick={() => removeRubric(index)}
                  disabled={rubrics.length === 1}
                  className="absolute top-2 right-2 text-gray-400 hover:text-red-500 disabled:opacity-30"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label>Display Name</label>
                    <input
                      type="text"
                      value={rubric.display_name}
                      onChange={(e) => updateRubric(index, "display_name", e.target.value)}
                      disabled={loading}
                    />
                  </div>
                  <div>
                    <label>Key</label>
                    <input
                      type="text"
                      value={rubric.metric_key}
                      onChange={(e) => updateRubric(index, "metric_key", e.target.value)}
                      disabled={loading}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label>Description</label>
                    <input
                      type="text"
                      value={rubric.description}
                      onChange={(e) => updateRubric(index, "description", e.target.value)}
                      disabled={loading}
                    />
                  </div>
                  <div>
                    <label>Min Value</label>
                    <input
                      type="number"
                      value={rubric.min_value}
                      onChange={(e) => updateRubric(index, "min_value", parseInt(e.target.value, 10))}
                      disabled={loading}
                    />
                  </div>
                  <div>
                    <label>Max Value</label>
                    <input
                      type="number"
                      value={rubric.max_value}
                      onChange={(e) => updateRubric(index, "max_value", parseInt(e.target.value, 10))}
                      disabled={loading}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-lg font-semibold">Trusted Sources</h2>
            <button type="button" onClick={addSource} className="btn btn-secondary text-sm">
              + Add Source
            </button>
          </div>
          {trustedSources.length === 0 ? (
            <p className="text-gray-400 dark:text-gray-500 text-sm">No trusted sources configured.</p>
          ) : (
            <div className="space-y-3">
              {trustedSources.map((source, index) => (
                <div key={index} className="flex items-center space-x-3">
                  <input
                    type="text"
                    value={source.domain}
                    onChange={(e) => updateSource(index, "domain", e.target.value)}
                    placeholder="e.g., cheese.com"
                    className="flex-1"
                    disabled={loading}
                  />
                  <input
                    type="number"
                    value={source.priority}
                    onChange={(e) => updateSource(index, "priority", parseInt(e.target.value, 10))}
                    className="w-20"
                    disabled={loading}
                  />
                  <button
                    type="button"
                    onClick={() => removeSource(index)}
                    className="text-gray-400 hover:text-red-500"
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-end space-x-4">
          <button
            type="button"
            onClick={() => router.back()}
            disabled={loading}
            className="btn btn-secondary"
          >
            Cancel
          </button>
          <button type="submit" disabled={loading} className="btn btn-primary">
            {loading ? "Creating..." : "Create Niche"}
          </button>
        </div>
      </form>
    </div>
  );
}
