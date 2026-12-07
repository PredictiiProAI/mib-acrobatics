"use client";

import { useId, useState, type ComponentProps } from "react";

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("ro").trim();

/**
 * Text input with a styled suggestion list. Replaces <datalist>, which Android WebView draws as a
 * grey floating box over the field above.
 */
export function SuggestInput({
  suggestions,
  value,
  defaultValue,
  onValueChange,
  ...props
}: Omit<ComponentProps<"input">, "list" | "value" | "defaultValue" | "onChange"> & {
  suggestions: string[];
  value?: string;
  defaultValue?: string | null;
  onValueChange?: (value: string) => void;
}) {
  const listId = useId();
  const [inner, setInner] = useState(defaultValue ?? "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const current = value ?? inner;
  const q = norm(current);
  const matches = [...new Set(suggestions)].filter((s) => norm(s) !== q && (!q || norm(s).includes(q))).slice(0, 8);
  const shown = open && matches.length > 0;

  const change = (v: string) => {
    if (value === undefined) setInner(v);
    onValueChange?.(v);
  };
  const pick = (v: string) => {
    change(v);
    setOpen(false);
    setActive(-1);
  };

  return (
    <div className="relative">
      <input
        {...props}
        value={current}
        autoComplete="off"
        role="combobox"
        aria-expanded={shown}
        aria-controls={listId}
        aria-autocomplete="list"
        onChange={(e) => {
          change(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={(e) => {
          setOpen(true);
          props.onFocus?.(e);
        }}
        onBlur={(e) => {
          setOpen(false);
          props.onBlur?.(e);
        }}
        onKeyDown={(e) => {
          if (shown && e.key === "ArrowDown") {
            e.preventDefault();
            setActive((i) => (i + 1) % matches.length);
          } else if (shown && e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => (i <= 0 ? matches.length - 1 : i - 1));
          } else if (shown && e.key === "Enter" && active >= 0) {
            e.preventDefault();
            pick(matches[active]);
          } else if (shown && e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          }
          props.onKeyDown?.(e);
        }}
      />
      {shown && (
        <ul
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-full z-30 mt-1 max-h-56 overflow-y-auto rounded-xl border border-white/10 bg-carbon py-1 shadow-card"
          data-testid="suggestions"
        >
          {matches.map((s, i) => (
            <li key={s} role="option" aria-selected={i === active}>
              <button
                type="button"
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(s)}
                className={`w-full px-4 py-2.5 text-left text-sm transition hover:bg-white/5 ${i === active ? "bg-white/5 text-neon-orange" : "text-white/80"}`}
              >
                {s}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
