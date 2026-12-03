import { useState, type ChangeEvent } from "react";
import { sig } from "./format";

interface NumberFieldProps {
  id: string;
  value: number;
  /** Called with each valid value as the user types. */
  onChange(value: number): void;
  /** Smallest accepted value. Default 0. */
  min?: number;
  className?: string;
}

/**
 * A number box that lets the user type freely ("0.", an empty box) and only reports
 * values that are finite and at least `min`. Shows the real value again when it loses focus.
 */
export function NumberField({ id, value, onChange, min = 0, className }: NumberFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);

  function handle(event: ChangeEvent<HTMLInputElement>) {
    const text = event.target.value;
    setDraft(text);
    if (text.trim() === "") return;
    const parsed = Number(text);
    if (Number.isFinite(parsed) && parsed >= min) onChange(parsed);
  }

  return (
    <input
      id={id}
      className={className ? `num ${className}` : "num"}
      type="number"
      inputMode="decimal"
      step="any"
      min={Number.isFinite(min) ? min : undefined}
      value={draft ?? sig(value, 4)}
      onChange={handle}
      onBlur={() => setDraft(null)}
    />
  );
}
