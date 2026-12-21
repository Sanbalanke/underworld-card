import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig({
  base: "./",
  plugins: [viteSingleFile()],
  build: {
    outDir: "dist",
    chunkSizeWarningLimit: 4000,
    cssCodeSplit: false,
    assetsInlineLimit: 100000000,
  },
});
