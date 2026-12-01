"use client";

import React, { useEffect, useState } from "react";
import { Minus, Plus } from "lucide-react";

/** Largest quantity the API accepts for one line. */
const MAX_QTY = 1_000_000;

/**
 * − [qty] + control where the number itself is a text box: the salesperson can tap it and type
 * 100 or 50 instead of pressing + a hundred times. Empty or invalid input goes back to the last
 * good value when the box loses focus.
 */
export function QuantityStepper({
  value,
  onChange,
  label,
}: {
  value: number;
  onChange: (next: number) => void;
  /** Accessible name for the number box, e.g. the item name. */
  label?: string;
}) {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);

  // Follow changes made by the − / + buttons (or the parent) while the box is not being typed in.
  useEffect(() => {
    if (!focused) setDraft(String(value));
  }, [value, focused]);

  const parse = (text: string): number | null => {
    const n = Number(text.replace(",", "."));
    if (!Number.isFinite(n) || n <= 0) return null;
    return Math.min(MAX_QTY, Math.round(n * 1000) / 1000);
  };

  const commit = () => {
    const n = parse(draft);
    if (n === null) setDraft(String(value));
    else {
      if (n !== value) onChange(n);
      setDraft(String(n));
    }
  };

  const step = (delta: number) => onChange(Math.max(1, Math.min(MAX_QTY, value + delta)));

  return (
    <div className="flex items-center bg-slate-100 rounded-xl p-1 border border-slate-200/80">
      <button
        type="button"
        onClick={() => step(-1)}
        aria-label="−1"
        className="w-7 h-7 rounded-lg bg-white text-slate-700 font-bold hover:bg-slate-200 flex items-center justify-center transition"
      >
        <Minus className="w-3.5 h-3.5" />
      </button>
      <input
        type="text"
        inputMode="decimal"
        enterKeyHint="done"
        value={draft}
        aria-label={label ? `${label} quantity` : "Quantity"}
        onFocus={(e) => {
          setFocused(true);
          e.target.select();
        }}
        onChange={(e) => {
          const text = e.target.value.replace(/[^0-9.,]/g, "").slice(0, 9);
          setDraft(text);
          const n = parse(text);
          if (n !== null) onChange(n);
        }}
        onBlur={() => {
          setFocused(false);
          commit();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        className="w-14 mx-1 py-1 text-center font-black text-sm text-slate-900 bg-white rounded-lg border border-transparent focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/30"
      />
      <button
        type="button"
        onClick={() => step(1)}
        aria-label="+1"
        className="w-7 h-7 rounded-lg bg-brand-primary text-white font-bold hover:bg-brand-deep flex items-center justify-center transition"
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
