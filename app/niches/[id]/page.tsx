"use client";

import { useState, useEffect } from "react";
import { useRouter, useParams } from "next/navigation";

interface Rubric {
  id?: number;
  metric_key: string;
  display_name: string;
  description: string;
  min_value: number;
  max_value: number;
}

interface TrustedSource {
  id?: number;
  domain: string;
  priority: number;
}

interface NicheData {
  id: number;
  name: string;
  slug: string;
  display_name: string | null;
  description_field_label: string | null;
  description_prompt: string | null;
  pairing_field_label: string | null;
  pairing_prompt: string | null;
  rubrics: Rubric[];
  trusted_sources: TrustedSource[];
}

export default function EditNichePage() {
  const router = useRouter();
  const params = useParams();
  const nicheId = params.id as string;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [formData, setFormData] = useState({
    name: "",
    slug: "",
    display_name: "",
    description_field_label: "Tasting Notes",
    description_prompt: "",
    pairing_field_label: "Pairing Suggestions",
    pairing_prompt: "",
  });

  const [rubrics, setRubrics] = useState<Rubric[]>([]);
  const [trustedSources, setTrustedSources] = useState<TrustedSource[]>([]);

  useEffect(() => {
    fetch(`/api/niches/${nicheId}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load niche");
        return data as NicheData;
      })
      .then((data) => {
        setFormData({
          name: data.name,
          slug: data.slug,
          display_name: data.display_name || "",
          description_field_label: data.description_field_label || "Tasting Notes",
          description_prompt: data.description_prompt || "",
          pairing_field_label: data.pairing_field_label || "Pairing Suggestions",
          pairing_prompt: data.pairing_prompt || "",
        });
        setRubrics(data.rubrics || []);
        setTrustedSources(data.trusted_sources || []);
        setLoading(false);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Failed to load niche");
        setLoading(false);
      });
  }, [nicheId]);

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

    // Only auto-generate metric_key for brand-new rubrics so existing product ratings are never orphaned
    if (field === "display_name" && typeof value === "string" && !updated[index].id) {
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
    setSaving(true);
    setError(null);

    try {
      const validRubrics = rubrics.filter((r) => r.metric_key && r.display_name);
      const validSources = trustedSources.filter((s) => s.domain.trim());

      const response = await fetch(`/api/niches/${nicheId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...formData,
          rubrics: validRubrics,
          trusted_sources: validSources,
        }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Failed to update niche");
      }

      router.push("/niches");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm("Are you sure you want to delete this niche? This cannot be undone.")) {
      return;
    }

    setDeleting(true);
    try {
      const response = await fetch(`/api/niches/${nicheId}`, { method: "DELETE" });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Failed to delete niche");
      }
      router.push("/niches");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-gray-600 dark:text-gray-400">Loading...</div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Edit Niche</h1>
        <button onClick={handleDelete} disabled={deleting} className="btn btn-danger">
          {deleting ? "Deleting..." : "Delete Niche"}
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-8">
        {error && (
          <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
            <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          </div>
        )}

        {/* Basic Info */}
        <div className="card">
          <h2 className="text-lg font-semibold mb-4">Basic Information</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label>Name</label>
              <input
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                required
                disabled={saving}
              />
            </div>
            <div>
              <label>Slug</label>
              <input
                type="text"
                value={formData.slug}
                onChange={(e) => setFormData({ ...formData, slug: e.target.value })}
                required
                disabled={saving}
              />
            </div>
            <div className="md:col-span-2">
              <label>Display Name</label>
              <input
                type="text"
                value={formData.display_name}
                onChange={(e) => setFormData({ ...formData, display_name: e.target.value })}
                disabled={saving}
              />
            </div>
          </div>
        </div>

        {/* AI Prompts & Field Labels */}
        <div className="card">
          <h2 className="text-lg font-semibold mb-2">AI Prompt Templates &amp; Field Labels</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
            Customize the section labels shown in Product forms &amp; storefronts, and the prompts Claude uses during Research &amp; Content Audit.
          </p>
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
                  placeholder="e.g., Tasting Notes or Performance Notes"
                  disabled={saving}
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
                  placeholder="e.g., Pairing Suggestions or Recommended Uses"
                  disabled={saving}
                />
              </div>
            </div>
            <div>
              <label>Primary Notes AI Prompt</label>
              <textarea
                rows={3}
                value={formData.description_prompt}
                onChange={(e) => setFormData({ ...formData, description_prompt: e.target.value })}
                placeholder="Instructions for AI when generating the primary notes..."
                disabled={saving}
              />
            </div>
            <div>
              <label>Secondary Notes AI Prompt</label>
              <textarea
                rows={3}
                value={formData.pairing_prompt}
                onChange={(e) => setFormData({ ...formData, pairing_prompt: e.target.value })}
                placeholder="Instructions for AI when generating pairings / recommended uses..."
                disabled={saving}
              />
            </div>
          </div>
        </div>

        {/* Rating Rubrics */}
        <div className="card">
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-lg font-semibold">Rating Rubrics</h2>
            <button type="button" onClick={addRubric} className="btn btn-secondary text-sm">
              + Add Metric
            </button>
          </div>
          <div className="space-y-4">
            {rubrics.map((rubric, index) => (
              <div key={rubric.id ?? index} className="border dark:border-gray-700 rounded-lg p-4 relative">
                <button
                  type="button"
                  onClick={() => removeRubric(index)}
                  aria-label="Remove rubric"
                  className="absolute top-2 right-2 text-gray-400 hover:text-red-500"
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
                      disabled={saving}
                    />
                  </div>
                  <div>
                    <label>Key {rubric.id ? "(locked to preserve existing ratings)" : ""}</label>
                    <input
                      type="text"
                      value={rubric.metric_key}
                      onChange={(e) => updateRubric(index, "metric_key", e.target.value)}
                      disabled={saving}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label>Description</label>
                    <input
                      type="text"
                      value={rubric.description || ""}
                      onChange={(e) => updateRubric(index, "description", e.target.value)}
                      disabled={saving}
                    />
                  </div>
                  <div>
                    <label>Min Value</label>
                    <input
                      type="number"
                      value={rubric.min_value}
                      onChange={(e) => updateRubric(index, "min_value", parseInt(e.target.value, 10))}
                      disabled={saving}
                    />
                  </div>
                  <div>
                    <label>Max Value</label>
                    <input
                      type="number"
                      value={rubric.max_value}
                      onChange={(e) => updateRubric(index, "max_value", parseInt(e.target.value, 10))}
                      disabled={saving}
                    />
                  </div>
                </div>
              </div>
            ))}
            {rubrics.length === 0 && (
              <p className="text-gray-400 dark:text-gray-500 text-sm">No rating rubrics defined.</p>
            )}
          </div>
        </div>

        {/* Trusted Sources */}
        <div className="card">
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-lg font-semibold">Trusted Sources</h2>
            <button type="button" onClick={addSource} className="btn btn-secondary text-sm">
              + Add Source
            </button>
          </div>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
            Domains prioritized by Tavily during AI product research.
          </p>
          {trustedSources.length === 0 ? (
            <p className="text-gray-400 dark:text-gray-500 text-sm">No trusted sources configured.</p>
          ) : (
            <div className="space-y-3">
              {trustedSources.map((source, index) => (
                <div key={source.id ?? index} className="flex items-center space-x-3">
                  <input
                    type="text"
                    value={source.domain}
                    onChange={(e) => updateSource(index, "domain", e.target.value)}
                    className="flex-1"
                    disabled={saving}
                  />
                  <input
                    type="number"
                    value={source.priority}
                    onChange={(e) => updateSource(index, "priority", parseInt(e.target.value, 10))}
                    className="w-20"
                    disabled={saving}
                  />
                  <button
                    type="button"
                    onClick={() => removeSource(index)}
                    aria-label="Remove source"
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
            disabled={saving}
            className="btn btn-secondary"
          >
            Cancel
          </button>
          <button type="submit" disabled={saving} className="btn btn-primary">
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </div>
      </form>
    </div>
  );
}
