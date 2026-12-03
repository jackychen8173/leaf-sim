// Small number-formatting helpers shared by the panels.

/** A number to a few significant figures, without trailing zeros: 0.0300000001 -> "0.03". */
export function sig(value: number, digits = 3): string {
  if (!Number.isFinite(value)) return "n/a";
  return String(Number(value.toPrecision(digits)));
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The clock: "3 h 05 min", "45 min", "50 s". */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  if (h === 0) return `${m} min`;
  return `${h} h ${String(m).padStart(2, "0")} min`;
}
