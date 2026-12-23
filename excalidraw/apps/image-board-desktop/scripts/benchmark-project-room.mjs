// Run with node scripts/benchmark-project-room.mjs from image-board-desktop.
// Synthetic v2 projects only. No Electron, network, real assets or user data.
import assert from "node:assert/strict";
import { resolveObjectURL } from "node:buffer";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const bundle = buildSync({
  stdin: {
    resolveDir: fileURLToPath(new URL("../", import.meta.url)),
    contents: `
      export { ProjectStore } from './kernel/projectStore';
      export { RoomHub } from './kernel/roomHub';
      export { diffScene } from './src/client/sceneSync';
      export { generationHistory } from './src/workspace/generationHistory';
      export { collectCanvasMaterials } from './src/workspace/canvasMaterials';
      export { buildBrowseLayout } from './src/workspace/browseLayout';
      export { BinaryImageLoader } from './src/canvas/binaryImageLoader';
    `,
  },
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
});
const { ProjectStore, RoomHub, diffScene, generationHistory, collectCanvasMaterials, buildBrowseLayout, BinaryImageLoader } =
  await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString("base64")}`);

const warmup = 5;
const samples = 40;
async function measure(run, after) {
  const times = [];
  for (let i = 0; i < samples + warmup; i++) {
    const start = performance.now();
    await run(i);
    if (i >= warmup) times.push(performance.now() - start);
    if (after) await after();
  }
  times.sort((a, b) => a - b);
  const percentile = q => +times[Math.ceil(q * samples) - 1].toFixed(3);
  return { p50: percentile(.5), p95: percentile(.95) };
}

function fixture(count) {
  const records = {};
  const elements = Array.from({ length: count }, (_, i) => {
    const fileId = `file-${i}`;
    records[fileId] = {
      fileId, assetPath: `assets/${fileId}.png`, mimeType: "image/png",
      width: 1280, height: 960, createdAt: new Date(1700000000000 + i * 1000).toISOString(),
      ...(i % 4 === 0 ? { sourceType: "generated", prompt: `产品设计，磨砂金属外壳 ${i}`, model: "fixture" } : { sourceType: "imported" }),
    };
    return {
      id: `e${i}`, type: "image", fileId, version: 1, versionNonce: 1,
      x: (i % 50) * 320, y: Math.floor(i / 50) * 250, width: 280, height: 210,
      angle: 0, isDeleted: false, opacity: 100, locked: false, groupIds: [],
    };
  });
  return { elements, records };
}

// Count retained file URLs, not bytes or decoded GPU memory. Supply an empty
// blob for every thumbnail so network and decoding cannot affect this probe.
async function scanCanvas(elements, records) {
  const files = new Map();
  const liveUrls = () => [...files.values()].filter(url => resolveObjectURL(url)).length;
  const view = { scrollX: 0, scrollY: 0, width: 1280, height: 800, zoom: { value: 1 } };
  const api = {
    getSceneElements: () => elements,
    getAppState: () => view,
    replaceFiles: batch => batch.forEach(file => files.set(file.id, file.dataURL)),
  };
  const client = { fetchAssetBlob: async () => ({ blob: new Blob(), mimeType: "image/png", actualRendition: "thumb" }) };
  const loader = new BinaryImageLoader(client, "fixture", () => api, () => records);
  try {
    await loader.sync();
    const initial = liveUrls();
    for (let row = 0; row < elements.length / 50; row += 3) {
      view.scrollY = -row * 250;
      for (let col = 0; col < 50; col += 4) {
        view.scrollX = -col * 320;
        await loader.sync();
      }
    }
    view.scrollX = view.scrollY = 0;
    await loader.sync();
    assert.equal(files.size, elements.length);
    return { initial, afterReturn: liveUrls() };
  } finally {
    loader.dispose();
    assert.equal(liveUrls(), 0, "thumbnail URLs should be released on dispose");
  }
}

async function benchmark(count) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "corestudio-bench-"));
  const project = path.join(root, "project");
  const hub = new RoomHub(new ProjectStore(path.join(root, "settings")), { persistDebounceMs: 60000 });
  try {
    const { elements, records } = fixture(count);
    let room = await hub.createAndOpen(project);
    room.appendElements(elements, "fixture");
    await room.mergeImageRecords(records);
    await room.flush();
    const before = room.data.scene;
    const after = { ...before, elements: [...elements] };
    after.elements[0] = { ...elements[0], x: 1, version: 2 };
    const timings = {};
    timings.diff = await measure(() => diffScene(before, after));
    const patch = diffScene(before, after);
    assert.equal(patch.upsert.length, 1);
    const move = () => {
      const first = room.data.scene.elements[0];
      patch.upsert[0] = { ...first, version: first.version + 1, x: first.x + 1 };
      room.updateScene(patch, "fixture");
    };
    timings.apply = await measure(move);
    await room.flush();
    timings.moveAndFlush = await measure(async () => { move(); await room.flush(); });
    const expectedX = room.data.scene.elements[0].x;
    timings.openActive = await measure(() => hub.open(project, true));
    await hub.close(room.projectId);
    timings.reopen = await measure(async () => { room = await hub.open(project, true); }, async () => {
      assert.equal(room.data.scene.elements[0].x, expectedX);
      assert.equal(room.data.scene.elements.length, count);
      assert.equal(Object.keys(room.data.imageRecords).length, count);
      await hub.close(room.projectId);
    });
    timings.listOneClosed = await measure(() => hub.listAvailableProjects());
    if (count === 2000) {
      for (let i = 1; i < 10; i++) {
        const another = await hub.createAndOpen(path.join(root, `project-${i}`));
        another.appendElements(elements, "fixture");
        await another.mergeImageRecords(records);
        await hub.close(another.projectId);
      }
      assert.equal((await hub.listAvailableProjects()).length, 10);
      timings.listTenClosed = await measure(() => hub.listAvailableProjects());
    }
    const initial = collectCanvasMaterials(elements, records);
    const moved = elements.slice();
    moved[0] = { ...elements[0], x: elements[0].x + 1 };
    assert.equal(collectCanvasMaterials(moved, records, initial).items, initial.items);
    timings.materialRebuild = await measure(() => collectCanvasMaterials(moved, records));
    timings.materialMove = await measure(() => collectCanvasMaterials(moved, records, initial));
    timings.history = await measure(() => generationHistory(records, initial.items));
    const ratios = elements.map(el => el.width / el.height);
    timings.gallery = await measure(() => buildBrowseLayout(ratios, 380));
    const files = await Promise.all([room.data.meta.sceneFile, "project.json"].map(name => fs.stat(path.join(project, name))));
    return { count, projectBytes: files[0].size + files[1].size, timingsMs: timings, canvasFiles: await scanCanvas(elements, records) };
  } finally {
    await hub.closeAll();
    await fs.rm(root, { recursive: true, force: true });
  }
}

globalThis.window = { devicePixelRatio: 1 };
console.log(JSON.stringify({ node: process.version, platform: process.platform, arch: process.arch, warmup, samples }));
for (const count of [500, 2000, 5000]) console.log(JSON.stringify(await benchmark(count)));
