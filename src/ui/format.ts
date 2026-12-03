// Small number-formatting helpers shared by the panels.

/** A number to a few significant figures, without trailing zeros: 0.0300000001 -> "0.03". */
export function sig(value: number, digits = 3): string {
  if (!Number.isFinite(value)) return "n/a";
  return String(Number(value.toPrecision(digits)));
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
