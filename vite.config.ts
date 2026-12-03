import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Relative paths, so the built site works from any folder (GitHub Pages, S3, a local file server).
  base: "./",
  plugins: [react()],
  worker: { format: "es" },
  server: { port: 5199, strictPort: false },
  test: { include: ["tests/**/*.test.ts"] },
});
