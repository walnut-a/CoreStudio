import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localResourcePath as ts } from "../../src/resources.ts";
import { manifest, verify } from "./cases.mjs";
import { load } from "./wasm.mjs";
import { buildGuests } from "./build.mjs";

const median = (values) => +[...values].sort((a, b) => a - b)[values.length >> 1].toFixed(4);

function timeBatch(fn, repeats) {
  let sum = 0;
  const start = performance.now();
  for (let i = 0; i < repeats; i++) sum += fn();
  const elapsed = performance.now() - start;
  assert.ok(sum > 0);
  return elapsed / repeats;
}

function worker(file) {
  // A new process for each measurement. Identical imports incl. the TS fallback.
  const start = performance.now();
  const guest = file === "ts" ? null : load(readFileSync(file), ts);
  const resolve = guest?.resolve ?? ts;
  const first = resolve("../data.json", "src/pages/app.tsx");
  const firstMs = performance.now() - start;
  assert.equal(first, "src/data.json");
  const batch = () => {
    let n = 0;
    for (const [source, base] of manifest) n += resolve(source, base)?.length ?? 0;
    return n;
  };
  for (const [source, base] of manifest) assert.equal(resolve(source, base), ts(source, base));
  timeBatch(batch, 100);
  const batchMs = median(Array.from({ length: 7 }, () => timeBatch(batch, 120)));
  const maxMiB = process.resourceUsage().maxRSS / 1024;
  let kernelNs = 0;
  if (guest) {
    // Same decoded path already in memory. Excludes encoding and result copy.
    const data = new TextEncoder().encode("src/components/../assets/松石绿.svg");
    guest.input.set(data);
    const fn = () => guest.kernel(data.length);
    assert.equal(fn(), Buffer.byteLength("src/assets/松石绿.svg"));
    timeBatch(fn, 10000);
    kernelNs = median(Array.from({ length: 7 }, () => timeBatch(fn, 100000) * 1e6));
  }
  console.log(JSON.stringify({ firstMs, batchMs, maxMiB, kernelNs, linear: guest?.memory ?? 0 }));
}

async function compare(dir) {
  const files = { ts: "ts", ...buildGuests(dir, median) };
  const names = Object.keys(files);
  const methods = { ts };
  for (const name of names) {
    if (name !== "ts") methods[name] = load(readFileSync(files[name]), ts).resolve;
    console.log(name, "verified", verify(methods[name], ts));
  }
  if (process.argv.includes("--browser")) {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    try {
      const page = await browser.newPage();
      const url =
        "data:text/javascript;base64," +
        readFileSync(new URL("./wasm.mjs", import.meta.url)).toString("base64");
      const expected = manifest.map(([source, base]) => ts(source, base));
      for (const file of [files.blood, files.rust]) {
        const actual = await page.evaluate(
          async ({ url, bytes, manifest }) => {
            const { load } = await import(url);
            const { resolve } = load(new Uint8Array(bytes));
            return manifest.map(([source, base]) => resolve(source, base));
          },
          { url, bytes: [...readFileSync(file)], manifest }
        );
        assert.deepEqual(actual, expected);
      }
      console.log("Chrome", browser.version(), manifest.length, "references per guest");
    } finally {
      await browser.close();
    }
  }
  const metrics = {};
  const order = (i) => names.map((_, j) => names[(i + j) % names.length]);
  for (let i = 0; i < 9; i++) {
    for (const name of order(i)) {
      const row = JSON.parse(
        execFileSync(
          process.execPath,
          ["--experimental-strip-types", import.meta.filename, "--worker", files[name]],
          { encoding: "utf8", timeout: 30000 }
        )
      );
      (metrics[name] ??= []).push(row);
    }
  }
  const { compilerProbe } = await import("./compile.mjs");
  const compile = await compilerProbe();
  const durations = { ts: [], rust: [], blood: [] };
  for (let i = 0; i < 36; i++) {
    for (const name of order(i)) {
      const ms = await compile(methods[name]);
      if (i >= 3) durations[name].push(ms);
    }
  }
  for (const name of names) {
    const rows = metrics[name];
    const stats = Object.fromEntries(
      Object.keys(rows[0]).map((k) => [k, median(rows.map((r) => r[k]))])
    );
    const sorted = durations[name].sort((a, b) => a - b);
    console.log(name, {
      ...stats,
      refsPerSec: Math.round((manifest.length * 1000) / stats.batchMs),
      compilerMs: median(sorted),
      compilerQ1: +sorted[8].toFixed(3),
      compilerQ3: +sorted[24].toFixed(3),
    });
  }
}

if (process.argv[2] === "--worker") worker(process.argv[3]);
else {
  const dir = mkdtempSync(join(tmpdir(), "artifact-path-"));
  try {
    await compare(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
