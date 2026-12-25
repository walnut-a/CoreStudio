import { createServer } from "node:http";
import { once } from "node:events";
import type { Plugin } from "vite";

// A separate listener serves only this empty shell. The selected files never
// travel through Vite, an HTTP upload, the file system or a project session.
export function originLab(parentPort: 5198 | 5200 = 5198): Plugin {
  const parentOrigin = "http://127.0.0.1:" + parentPort;
  const shell = `<!doctype html><meta charset="utf-8"><script>
function receive(event) {
  if (event.source !== parent || event.origin !== "${parentOrigin}" ||
      typeof event.data?.labHtml !== "string") return;
  removeEventListener("message", receive);
  document.open();
  document.write(event.data.labHtml);
  document.close();
}
addEventListener("message",receive);
parent.postMessage({lab:1,type:"shell"},"${parentOrigin}");
</script>`;

  let port: number;
  return {
    name: "html-lab-origin",
    async configureServer(vite) {
      if (!vite.httpServer) throw Error("Standalone dev:html server required");
      const server = createServer((req, res) => {
        if (
          req.method !== "GET" ||
          req.url !== "/" ||
          !/^[a-f0-9-]{36}\.localhost:\d+$/.test(req.headers.host ?? "") ||
          !req.headers.host?.endsWith(":" + port)
        ) {
          res.writeHead(404).end();
          return;
        }
        res
          .writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
            "Permissions-Policy":
              "camera=(), microphone=(), geolocation=(), display-capture=(), usb=(), serial=(), clipboard-read=(), clipboard-write=()",
            "Content-Security-Policy": [
              "sandbox allow-scripts allow-same-origin",
              "frame-ancestors " + parentOrigin,
              "default-src 'none'",
              "script-src 'unsafe-inline' blob:",
              "style-src 'unsafe-inline'",
              "img-src data: blob:",
              "media-src data: blob:",
              "font-src data: blob:",
              "base-uri 'none'",
              "form-action 'none'",
              "connect-src 'none'",
              "worker-src blob:",
            ].join("; "),
          })
          .end(shell);
      });
      vite.httpServer.once("close", () => server.close());
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const address = server.address();
      if (!address || typeof address === "string")
        throw Error("Missing Lab port");
      port = address.port;
    },
    transformIndexHtml() {
      return [
        {
          tag: "meta",
          attrs: { name: "lab-origin-port", content: String(port) },
          injectTo: "head",
        },
      ];
    },
  };
}
