import { createServer } from "node:http";
import { oxcTransform } from "./oxc.mjs";
import { createSamples } from "./samples";
import { once } from "node:events";
import { defineConfig } from "vite";
import { presentationHeaders, embeddedScript, createResourceMapper } from "../src/server";

// Serve only the fixtures below. Never expose the Vite server on the preview origins.
const mapper = createResourceMapper({
  image: (ext) => ext === ".svg",
  font: () => false,
  maxStyleBytes: 1024,
  error: (code) => new Error(code),
});
const style = `body{margin:0;padding:8%;font:15px/1.65 system-ui;color:#253b39;background:#faf9f6}
small{letter-spacing:2px;color:#56746d}h1{font-size:clamp(24px,5vw,42px);letter-spacing:-.04em;margin:12px 0}
img{width:100%;border-radius:12px;display:block;margin:18px 0}
input,button{font:inherit;padding:9px;border-radius:7px;border:1px solid #ccc;background:white;max-width:90%}
footer{margin-top:50vh}`;
const radio = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 265">
<defs><pattern id="dots" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.6" fill="#263e3d"/></pattern>
<linearGradient id="case" x2="0" y2="1"><stop stop-color="#96b7a9"/><stop offset="1" stop-color="#557b71"/></linearGradient></defs>
<rect width="480" height="265" fill="#e4e7df"/><ellipse cx="246" cy="210" rx="155" ry="9" fill="#263b3030"/>
<rect x="114" y="62" rx="6" width="259" height="150" fill="#415d55"/><rect x="108" y="55" rx="11" width="264" height="151" fill="url(#case)"/>
<rect x="126" y="72" width="138" height="117" fill="url(#dots)" rx="9"/>
<circle cx="318" cy="114" r="33" fill="#41605a"/><circle cx="318" cy="110" r="32" fill="#f3efdf"/><path d="M318 81v12" stroke="#354840" stroke-width="3"/>
<rect x="289" y="163" width="57" height="9" rx="4" fill="#354840"/><circle cx="310" cy="167" r="8" fill="#ee8037"/></svg>`;
const bundle = mapper.mapHtmlResources(
  `<link rel="stylesheet" href="style.css"><small>01 / MATERIAL STUDY</small><h1>松石绿 · 桌面收音机</h1>
<img src="radio.svg" alt="收音机"><p>细砂表面与暖白旋钮，搭配橙色滑块。</p><input placeholder="输入试用备注"><footer>页面底部</footer>`,
  (path) => path
);
const sample = createSamples(
  bundle,
  `<style>${style}</style><button onclick="this.textContent='计数 '+ ++window.n">计数 0</button><script>window.n=0</script>`,
  process.env.ARTIFACT_TRANSFORM === "oxc" ? oxcTransform() : undefined
);
let port: number;
export default defineConfig({
  plugins: [
    {
      name: "artifact-fixtures",
      async configureServer(vite) {
        vite.middlewares.use("/__samples", (req, res) => {
          const page = sample(req.url?.slice(1) ?? "");
          if (!page || req.method !== "GET") return res.writeHead(404).end();
          void page
            .then(({ diagnostics }) => {
              res
                .writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" })
                .end(JSON.stringify(diagnostics));
            })
            .catch(() => res.writeHead(500).end());
        });
        const server = createServer((req, res) => {
          if (
            req.method !== "GET" ||
            !/^[0-9a-f-]{36}\.localhost:\d+$/.test(req.headers.host ?? "") ||
            !req.headers.host?.endsWith(":" + port)
          )
            return res.writeHead(404).end();
          const pending = sample(req.url?.slice(1) ?? "");
          if (pending)
            return void pending
              .then(({ html: page }) => {
                if (!page) return res.writeHead(404).end();
                return res
                  .writeHead(200, {
                    ...presentationHeaders,
                    "Content-Type": "text/html; charset=utf-8",
                    "Cache-Control": "no-store",
                  })
                  .end(
                    (page.startsWith("<!doctype") ? "" : "<!doctype html><meta charset=utf-8>") +
                      page +
                      embeddedScript
                  );
              })
              .catch(() => res.writeHead(500).end());
          if (req.url === "/style.css")
            return res.writeHead(200, { "Content-Type": "text/css" }).end(style);
          if (req.url === "/radio.svg")
            return res.writeHead(200, { "Content-Type": "image/svg+xml" }).end(radio);
          res.writeHead(404).end();
        });
        vite.httpServer!.once("close", () => server.close());
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        const address = server.address();
        if (!address || typeof address === "string") throw Error("No fixture port");
        port = address.port;
      },
      transformIndexHtml: () => [
        { tag: "meta", attrs: { name: "preview-port", content: String(port) }, injectTo: "head" },
      ],
    },
  ],
});
