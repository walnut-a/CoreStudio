import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { defineConfig } from "vite";
import { originLab } from "./scripts/html-lab-origin.mts";
import desktop from "./vite.config.mts";

// Share at most one system reading per second across local Lab tabs.
// XNU exports the dispatch pressure level, not the internal VM enum.
let readAt = -Infinity;
let sample: Promise<number | null>;
function pressure() {
  if (Date.now() - readAt >= 1000) {
    readAt = Date.now();
    sample =
      process.platform === "darwin"
        ? promisify(execFile)(
            "/usr/sbin/sysctl",
            ["-n", "kern.memorystatus_vm_pressure_level"],
            { timeout: 800 },
          ).then(
            ({ stdout }) => Number(stdout.trim()),
            () => null,
          )
        : Promise.resolve(null);
  }
  return sample;
}

// Dev-only. No desktop, project data, API session or production build entry.
export default defineConfig({
  ...desktop,
  plugins: [
    ...(desktop.plugins ?? []),
    originLab(),
    {
      name: "html-canvas-lab-home",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url === "/__html-lab/pressure" && req.method === "GET") {
            void pressure().then((level) => {
              res.writeHead(200, {
                "Content-Type": "application/json",
                "Cache-Control": "no-store",
                "Cross-Origin-Resource-Policy": "same-origin",
              });
              res.end(JSON.stringify({ level }));
            });
            return;
          }
          if (req.url === "/" || req.url === "/index.html") {
            res.writeHead(302, { Location: "/html-canvas-lab.html" });
            res.end();
          } else next();
        });
      },
    },
  ],
  server: {
    host: "127.0.0.1",
    port: 5198,
    strictPort: true,
    hmr: false,
    headers: { "Content-Security-Policy": "frame-ancestors 'none'" },
    fs: {
      allow: [
        path.resolve(__dirname, "../.."),
        path.resolve(__dirname, "../../../website/assets"),
      ],
    },
  },
});
