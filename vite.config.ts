import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

// Версія в шапці (index.html: %VITE_APP_VERSION%) — з package.json, одне джерело.
process.env.VITE_APP_VERSION = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).version;

// base: відносний — сайт працює і з кастомним доменом, і з
// підшляхом GitHub Pages (/case_generator_3d/) без перезбірки.
export default defineConfig({
  base: "./",
  build: {
    outDir: "dist",
    // three.js сам по собі ~550 КБ; ділити його немає сенсу — прев'ю
    // потрібне одразу при відкритті сторінки.
    chunkSizeWarningLimit: 700,
  },
  // Воркер геометрії імпортує manifold-3d (ESM + WASM) — потрібен ES-формат.
  worker: {
    format: "es",
  },
});
