'use client';

import { useState, useEffect } from 'react';
import type { CheeseGenerationOutput } from '@/lib/ai-types';

interface Cheese {
  id: number;
  name: string;
  type: string | string[];
  origin: string | null;
  tasting_notes: string | null;
  pairing_suggestions: string | null;
  ratings: Record<string, number> | null;
  affiliate_url: string | null;
}

type GenerationStatus = 'idle' | 'loading' | 'done' | 'error' | 'applied';

interface AuditEntry {
  status: GenerationStatus;
  generated: CheeseGenerationOutput | null;
  edited: CheeseGenerationOutput | null;
  error?: string;
}

export default function CheeseAuditClient() {
  const [cheeses, setCheeses] = useState<Cheese[]>([]);
  const [audit, setAudit] = useState<Record<number, AuditEntry>>({});
  const [loadingAll, setLoadingAll] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/ai/cheeses')
      .then(r => r.json())
      .then((data: Cheese[]) => {
        setCheeses(data);
        const initial: Record<number, AuditEntry> = {};
        data.forEach(c => { initial[c.id] = { status: 'idle', generated: null, edited: null }; });
        setAudit(initial);
      })
      .catch(() => setFetchError('Failed to load cheeses'));
  }, []);

  const generateOne = async (cheese: Cheese) => {
    setAudit(prev => ({ ...prev, [cheese.id]: { ...prev[cheese.id], status: 'loading' } }));
    try {
      const typeArr = Array.isArray(cheese.type) ? cheese.type : [cheese.type].filter(Boolean);
      const res = await fetch('/api/ai/generate-cheese', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: cheese.name, type: typeArr, origin: cheese.origin }),
      });
      const data = await res.json() as CheeseGenerationOutput;
      setAudit(prev => ({
        ...prev,
        [cheese.id]: { status: 'done', generated: data, edited: structuredClone(data) },
      }));
    } catch {
      setAudit(prev => ({
        ...prev,
        [cheese.id]: { ...prev[cheese.id], status: 'error', error: 'Generation failed' },
      }));
    }
  };

  const generateAll = async () => {
    setLoadingAll(true);
    for (const cheese of cheeses) {
      await generateOne(cheese);
    }
    setLoadingAll(false);
  };

  const applyOne = async (cheese: Cheese) => {
    const entry = audit[cheese.id];
    if (!entry?.edited) return;
    const res = await fetch('/api/ai/apply-cheese', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: cheese.id, content: entry.edited }),
    });
    if (res.ok) {
      setAudit(prev => ({ ...prev, [cheese.id]: { ...prev[cheese.id], status: 'applied' } }));
    }
  };

  const applyAll = async () => {
    for (const cheese of cheeses) {
      const entry = audit[cheese.id];
      if (entry?.status === 'done') {
        await applyOne(cheese);
      }
    }
  };

  const updateEdited = (id: number, field: 'tasting_notes' | 'pairing_suggestions', value: string) => {
    setAudit(prev => {
      const entry = prev[id];
      if (!entry?.edited) return prev;
      return {
        ...prev,
        [id]: { ...entry, edited: { ...entry.edited, [field]: value } },
      };
    });
  };

  const updateRating = (id: number, metric: string, value: number) => {
    setAudit(prev => {
      const entry = prev[id];
      if (!entry?.edited) return prev;
      return {
        ...prev,
        [id]: {
          ...entry,
          edited: {
            ...entry.edited,
            ratings: { ...entry.edited.ratings, [metric]: value },
          },
        },
      };
    });
  };

  if (fetchError) return <p className="text-red-500">{fetchError}</p>;
  if (!cheeses.length) return <p className="text-gray-500 p-4">Loading cheeses…</p>;

  const doneCount = Object.values(audit).filter(e => e.status === 'done').length;
  const appliedCount = Object.values(audit).filter(e => e.status === 'applied').length;

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap gap-3 items-center bg-white dark:bg-gray-800 rounded-lg p-4 shadow-sm border border-gray-200 dark:border-gray-700">
        <button
          onClick={generateAll}
          disabled={loadingAll}
          className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed font-medium"
        >
          {loadingAll ? 'Generating…' : `Generate All (${cheeses.length})`}
        </button>
        <button
          onClick={applyAll}
          disabled={doneCount === 0}
          className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed font-medium"
        >
          Apply All Ready ({doneCount})
        </button>
        <span className="text-sm text-gray-500 dark:text-gray-400 ml-auto">
          {appliedCount}/{cheeses.length} applied
        </span>
      </div>

      {/* Cheese rows */}
      {cheeses.map(cheese => {
        const entry = audit[cheese.id];
        const existingRatings = cheese.ratings ?? { flavor_intensity: 0, complexity: 0, creaminess: 0, overall_rating: 0 };

        return (
          <div
            key={cheese.id}
            className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden"
          >
            {/* Cheese header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-750">
              <div>
                <h2 className="text-lg font-bold text-gray-900 dark:text-white">{cheese.name}</h2>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  {Array.isArray(cheese.type) ? cheese.type.join(', ') : cheese.type} · {cheese.origin ?? 'Unknown origin'}
                </p>
              </div>
              <div className="flex gap-2 items-center">
                {entry?.status === 'applied' && (
                  <span className="text-xs font-semibold text-green-700 dark:text-green-400 bg-green-100 dark:bg-green-900/30 px-2 py-1 rounded">
                    ✓ Applied
                  </span>
                )}
                <button
                  onClick={() => generateOne(cheese)}
                  disabled={entry?.status === 'loading'}
                  className="px-3 py-1.5 text-sm bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded-lg hover:bg-blue-200 disabled:opacity-50"
                >
                  {entry?.status === 'loading'
                    ? '⏳ Generating…'
                    : entry?.status === 'done' || entry?.status === 'applied'
                    ? '🔄 Re-roll'
                    : '✨ Generate'}
                </button>
                {entry?.status === 'done' && (
                  <button
                    onClick={() => applyOne(cheese)}
                    className="px-3 py-1.5 text-sm bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 rounded-lg hover:bg-green-200"
                  >
                    ✓ Apply
                  </button>
                )}
              </div>
            </div>

            {/* Side-by-side comparison */}
            {(entry?.status === 'done' || entry?.status === 'applied') && entry.edited && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-0 divide-y lg:divide-y-0 lg:divide-x divide-gray-100 dark:divide-gray-700">
                {/* Original */}
                <div className="p-6 space-y-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                    Original (Current DB)
                  </h3>
                  <div>
                    <p className="text-xs font-medium text-gray-500 mb-1">Tasting Notes</p>
                    <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap">
                      {cheese.tasting_notes || '(empty)'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-gray-500 mb-1">Pairing Suggestions</p>
                    <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap">
                      {cheese.pairing_suggestions || '(empty)'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-gray-500 mb-2">Ratings</p>
                    <div className="grid grid-cols-2 gap-2">
                      {Object.entries(existingRatings).map(([k, v]) => (
                        <div key={k} className="text-sm">
                          <span className="text-gray-500 capitalize">{k.replace(/_/g, ' ')}: </span>
                          <span className="font-semibold text-gray-700 dark:text-gray-300">{v}/10</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* AI-generated / editable */}
                <div className="p-6 space-y-4 bg-blue-50/40 dark:bg-blue-950/10">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                    AI Generated (Editable)
                  </h3>
                  <div>
                    <p className="text-xs font-medium text-gray-500 mb-1">Tasting Notes</p>
                    <textarea
                      className="w-full text-sm p-2 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-200 resize-none focus:outline-none focus:ring-2 focus:ring-blue-400"
                      rows={4}
                      value={entry.edited.tasting_notes}
                      onChange={e => updateEdited(cheese.id, 'tasting_notes', e.target.value)}
                    />
                  </div>
                  <div>
                    <p className="text-xs font-medium text-gray-500 mb-1">Pairing Suggestions</p>
                    <textarea
                      className="w-full text-sm p-2 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-200 resize-none focus:outline-none focus:ring-2 focus:ring-blue-400"
                      rows={4}
                      value={entry.edited.pairing_suggestions}
                      onChange={e => updateEdited(cheese.id, 'pairing_suggestions', e.target.value)}
                    />
                  </div>
                  <div>
                    <p className="text-xs font-medium text-gray-500 mb-2">Ratings</p>
                    <div className="grid grid-cols-2 gap-3">
                      {Object.entries(entry.edited.ratings).map(([k, v]) => (
                        <div key={k}>
                          <label className="text-xs text-gray-500 capitalize block mb-1">
                            {k.replace(/_/g, ' ')}
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="range"
                              min={1}
                              max={10}
                              value={v}
                              onChange={e => updateRating(cheese.id, k, parseInt(e.target.value))}
                              className="flex-1 accent-blue-600"
                            />
                            <span className="text-sm font-semibold text-blue-700 dark:text-blue-300 w-8 text-right">
                              {v}/10
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {entry?.status === 'error' && (
              <div className="px-6 py-4 text-sm text-red-600 dark:text-red-400">
                {entry.error ?? 'Unknown error'} —{' '}
                <button onClick={() => generateOne(cheese)} className="underline">retry</button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
