// Helpers for the "Save and share" panel: find the leaf canvas, add a caption under it, hand a file to the browser.

const FONT = `"Atkinson Hyperlegible", system-ui, sans-serif`;

/** The canvas the leaf is drawn on, or null before the leaf has loaded. */
export function findLeafCanvas(): HTMLCanvasElement | null {
  return document.querySelector<HTMLCanvasElement>(".leaf-area canvas");
}

/** Offer a file for download. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function downloadText(text: string, fileName: string, mime: string): void {
  downloadBlob(new Blob([text], { type: `${mime};charset=utf-8` }), fileName);
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/png"));
}

/** Break text into lines no wider than maxWidth (greedy; " = " never splits). */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.replace(/ = /g, " = ").split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(trial).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = trial;
    }
  }
  if (line) lines.push(line);
  return lines.length > 0 ? lines : [""];
}

/**
 * A copy of the leaf drawing with a white caption strip underneath.
 * captionLines[0] is written in bold; the rest in regular type, wrapped to the picture's width.
 */
export function captionedCanvas(source: HTMLCanvasElement, captionLines: string[]): HTMLCanvasElement {
  const scale = source.clientWidth > 0 ? source.width / source.clientWidth : 1;
  const size = 15 * scale, lineHeight = 21 * scale, pad = 12 * scale;
  const maxWidth = Math.max(10, source.width - 2 * pad);

  const measure = document.createElement("canvas").getContext("2d");
  const rows: { text: string; bold: boolean }[] = [];
  captionLines.forEach((text, i) => {
    if (measure) measure.font = `${i === 0 ? 700 : 400} ${size}px ${FONT}`;
    const parts = measure ? wrap(measure, text, maxWidth) : [text];
    for (const part of parts) rows.push({ text: part, bold: i === 0 });
  });

  const strip = Math.round(rows.length * lineHeight + 2 * pad - (lineHeight - size));
  const out = document.createElement("canvas");
  out.width = source.width;
  out.height = source.height + strip;
  const ctx = out.getContext("2d");
  if (!ctx) return out;
  ctx.drawImage(source, 0, 0);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, source.height, out.width, strip);
  ctx.fillStyle = "#c9d1ca";
  ctx.fillRect(0, source.height, out.width, Math.max(1, Math.round(scale)));
  ctx.fillStyle = "#17201b";
  ctx.textBaseline = "top";
  rows.forEach((row, i) => {
    ctx.font = `${row.bold ? 700 : 400} ${size}px ${FONT}`;
    ctx.fillText(row.text, pad, source.height + pad + i * lineHeight);
  });
  return out;
}
