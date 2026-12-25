import { defineConfig } from "vite";
import { originLab } from "../../apps/image-board-desktop/scripts/html-lab-origin.mts";

export default defineConfig({
  plugins: [originLab(5200)],
  server: {
    host: "127.0.0.1",
    port: 5200,
    strictPort: true,
    hmr: false,
    headers: { "Content-Security-Policy": "frame-ancestors 'none'" },
  },
});
