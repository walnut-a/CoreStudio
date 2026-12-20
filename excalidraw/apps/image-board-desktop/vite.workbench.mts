import path from "node:path";
import { defineConfig } from "vite";
import desktop from "./vite.config.mts";

// Separate entry points for the lab. Desktop packaging never loads the fixtures.
export default defineConfig({
  ...desktop,
  server: {
    hmr: false,
    host: "127.0.0.1",
    port: 5286,
    strictPort: true,
    fs: {
      allow: [
        path.resolve(__dirname, "../.."),
        path.resolve(__dirname, "../../../website/assets"),
      ],
    },
  },
  build: {
    ...desktop.build,
    outDir: "dist-workbench",
    rollupOptions: {
      ...desktop.build?.rollupOptions,
      input: {
        main: path.resolve(__dirname, "workbench-lab.html"),
        story: path.resolve(__dirname, "workbench-story.html"),
      },
    },
  },
});
