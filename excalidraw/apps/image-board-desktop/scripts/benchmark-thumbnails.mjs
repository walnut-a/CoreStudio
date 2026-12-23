// Standalone transport experiment. Run `node scripts/benchmark-thumbnails.mjs`
// with Python 3 + Pillow installed. Open the printed URL in Chromium; /rotate
// separately tests moving the first item to the end. /strategies runs the
// bounded-cache and invalidation experiment. Add --textured for larger JPEGs.
// Use one page at a time. Stop with Ctrl+C.
// No Electron, user projects, app settings or production routes are used.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createReadStream } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { compareStrategies } from "./thumbnail-strategies.mjs";

const bundle = buildSync({
  entryPoints: [fileURLToPath(new URL("../kernel/assetPipeline.ts", import.meta.url))],
  platform: "node", bundle: true, write: false, format: "esm",
});
const { AssetPipeline } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString("base64")}`);
const assets = new AssetPipeline();
const count = 1042; // 1000 originals, two sets of 20 insertions, two replacements
const root = await mkdtemp(path.join(tmpdir(), "cs-thumb-bench-"));
const room = { projectPath: root, data: { imageRecords: {} } };
const token = randomUUID();
const counters = { options: 0, gets: 0, bodyBytes: 0 };
const listen = async server => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${server.address().port}`;
};

// Every endpoint resolves the same disk-cached JPEG through the production pipeline.
// A singleton streams its bytes unchanged. A batch has one uint32 length per JPEG.
async function serve(req, res) {
  if (req.headers.origin !== origin) return res.writeHead(403).end();
  res.setHeader("Access-Control-Allow-Origin", origin);
  if (req.method === "OPTIONS") {
    counters.options++;
    return res.writeHead(204, { "Access-Control-Allow-Methods": "GET", "Access-Control-Allow-Headers": "Authorization", "Access-Control-Max-Age": "600" }).end();
  }
  const match = /^\/thumb\/(\d+)\/(\d+)\?run=\d+$/.exec(req.url);
  const selection = /^\/set\/(\d{1,4}(?:,\d{1,4}){0,23})\?run=\d+$/.exec(req.url);
  if (req.method !== "GET" || (!match && !selection) || req.headers.authorization !== `Bearer ${token}`) return res.writeHead(403).end();
  const ids = selection?.[1].split(",").map(Number);
  const start = ids ? ids[0] : Number(match[1]), size = ids ? ids.length : Number(match[2]);
  if (!size || size > 32 || (ids ? ids.some(id => id >= count) : start + size > count)) return res.writeHead(400).end();
  counters.gets++;
  res.setHeader("Cache-Control", "private, max-age=600, immutable");
  const resolve = async i => {
    const asset = await assets.resolveAsset(room, String(i), "thumb");
    if (asset.actualRendition !== "thumb" || asset.size > 1024 * 1024) throw Error("invalid thumbnail");
    return asset;
  };
  if (size === 1) {
    const asset = await resolve(start);
    counters.bodyBytes += asset.size;
    res.writeHead(200, { "Content-Type": asset.mimeType, "Content-Length": asset.size });
    return pipeline(createReadStream(asset.filePath), res);
  }
  const images = new Array(size);
  // Two browser requests x three readers = six concurrent images, like single GETs.
  let next = 0;
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (next < size) {
      const i = next++;
      images[i] = await readFile((await resolve(ids ? ids[i] : start + i)).filePath);
    }
  }));
  const header = Buffer.alloc(4 * size);
  images.forEach((bytes, i) => header.writeUInt32LE(bytes.length, i * 4));
  const body = Buffer.concat([header, ...images]);
  counters.bodyBytes += body.length;
  res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": body.length });
  res.end(body);
}

// This function is serialized into the isolated test page. The delay represents
// mounting, not real rendering. Only the first six images can overlap that delay.
async function benchmark(base, token, rounds, delay, rotation) {
  const output = document.querySelector("pre");
  const rows = [];
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const stats = () => fetch("/stats", { cache: "no-store" }).then(r => r.json());
  const run = async (n, mode, runId, warm) => {
    const batch = mode.includes("batch"), early = mode.includes("early");
    const before = await stats();
    const t = performance.now();
    const elapsed = () => performance.now() - t;
    // Background scheduling can delay timers: measure the actual gate, not the target.
    const mounted = wait(delay).then(elapsed);
    const shifted = rotation && warm;
    let cursor = shifted ? 1 : 0, decoded = 0, first, six, bytes = 0;
    const load = async (start, size) => {
      const result = await fetch(`${base}/thumb/${start}/${size}?run=${runId}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!result.ok) throw Error(`HTTP ${result.status}`);
      const data = await result.blob();
      bytes += data.size;
      const header = size === 1 ? null : new DataView(await data.slice(0, size * 4).arrayBuffer());
      let offset = header ? size * 4 : 0;
      const images = Array.from({ length: size }, (_, i) => {
        const length = header ? header.getUint32(i * 4, true) : data.size;
        const blob = header ? data.slice(offset, offset + length, "image/jpeg") : data;
        offset += length;
        return blob;
      });
      if (offset !== data.size) throw Error("bad batch length");
      // Bound decoding to six images across active requests.
      let index = 0;
      await Promise.all(Array.from({ length: batch ? 3 : 1 }, async () => {
        while (index < size) {
          const bitmap = await createImageBitmap(images[index++]);
          if (bitmap.width !== 320 || bitmap.height !== 200) throw Error("bad dimensions");
          bitmap.close();
          decoded++;
          if (decoded === 1) first = elapsed();
          if (decoded === 6) six = elapsed();
        }
      }));
    };
    const pool = limit => Promise.all(Array.from({ length: batch ? 2 : 6 }, async () => {
      while (cursor < limit) {
        const start = cursor;
        const size = Math.min(batch ? 24 : 1, limit - cursor);
        cursor += size;
        await load(start, size);
      }
    }));
    const [, gate] = await Promise.all([early ? pool(6) : null, mounted]);
    await pool(n);
    if (shifted) await load(0, 1);
    const all = elapsed();
    if (decoded !== n) throw Error(`missing images ${decoded}/${n}`);
    const after = await stats();
    const row = { n, mode, warm, shifted, runId, first, six, gate, usable: Math.max(gate, first), all, bytes };
    for (const k in before) row[k] = after[k] - before[k];
    rows.push(row);
    output.textContent = `${rows.length} samples; latest: ${JSON.stringify(row)}`;
  };
  const modes = rotation ? ["single", "batch"] : ["single", "batch", "early", "early-batch"];
  // Keep pairs warm, but never accidentally reuse a previous page run's cache.
  let id = Date.now() * 100;
  for (const n of rotation ? [1000] : [100, 500, 1000]) {
    for (let r = 0; r < rounds; r++) {
      for (let k = 0; k < modes.length; k++) {
        const mode = modes[(k + r) % modes.length];
        await run(n, mode, ++id, false);
        await run(n, mode, id, true);
      }
    }
  }
  const median = values => {
    const sorted = values.sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  };
  const summary = [];
  const groups = new Map();
  for (const row of rows) {
    const key = `${row.n}:${row.mode}:${row.warm}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  for (const samples of groups.values()) {
    const { n: size, mode, warm, shifted } = samples[0];
    const cache = shifted ? "shifted" : warm ? "warm" : "cold";
    const p50 = select => Number(median(samples.map(select)).toFixed(1));
    summary.push({ size, mode, cache, firstMs: p50(row => row.usable - row.gate),
      sixMs: p50(row => Math.max(0, row.six - row.gate)), allMs: p50(row => row.all - row.gate),
      options: p50(row => row.options), gets: p50(row => row.gets), bodyBytes: p50(row => row.bodyBytes) });
  }
  console.table(summary);
  output.textContent = JSON.stringify({ summary, rows }, null, 2);
  document.title = "Complete";
}

const transport = createServer((req, res) => { serve(req, res).catch(() => res.destroy()); });
const page = createServer((req, res) => {
  if (req.url === "/stats") return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(counters));
  if (!["/", "/rotate", "/strategies"].includes(req.url)) return res.writeHead(404).end();
  const experiment = req.url === "/strategies" ? compareStrategies : benchmark;
  res.writeHead(200, { "Content-Type": "text/html", "Cache-Control": "no-store" });
  res.end(`<!doctype html><title>Thumbnail benchmark</title><pre>Starting</pre><script>(${experiment})(${JSON.stringify(base)},${JSON.stringify(token)},4,250,${req.url === "/rotate"}).catch(e=>{document.title='Failed';document.querySelector('pre').textContent=e.message})</script>`);
});
let base, origin;
try {
  execFileSync("python3", ["-c", `
from PIL import Image,ImageDraw
from pathlib import Path
import sys,random
rng=random.Random(17)
root=Path(sys.argv[1]); thumbs=root/'cache/thumbnails'; thumbs.mkdir(parents=True)
for i in range(int(sys.argv[2])):
    im=Image.new('RGB',(320,200),((53*i)%223,50+(i*17)%190,80+(i*31)%171))
    d=ImageDraw.Draw(im); d.ellipse((i%120,10,220+i%80,192),fill=(240,236,228)); d.text((146,85),str(i),fill='black')
    if sys.argv[3]=='textured':
        noise=Image.frombytes('L', im.size, rng.randbytes(320*200)).convert('RGB')
        im=Image.blend(im,noise,0.3)
    image=thumbs/f'{i}-1600x1000-320.jpg'
    im.save(image,quality=88)
    # JPEG COM segment carries the fixture ID, checked independently of batch position.
    data=image.read_bytes()
    image.write_bytes(data[:2]+bytes([255,254,0,4])+i.to_bytes(2,'big')+data[2:])
    # The original is stat'ed but never served in this warm-disk test.
    (root/f'{i}.jpg').touch()
`, root, String(count), process.argv.includes("--textured") ? "textured" : "flat"]);
  for (let i = 0; i < count; i++) {
    room.data.imageRecords[i] = { assetPath: `${i}.jpg`, width: 1600, height: 1000, mimeType: "image/jpeg" };
  }
  base = await listen(transport);
  origin = await listen(page);
  console.log(origin);
  await new Promise(resolve => {
    process.once("SIGINT", resolve);
    process.once("SIGTERM", resolve);
  });
} finally {
  for (const server of [page, transport]) {
    server.close();
    server.closeAllConnections();
  }
  await rm(root, { recursive: true, force: true });
}
