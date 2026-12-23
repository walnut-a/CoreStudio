// Serialized into the benchmark page. No product state or real project identifiers.
export async function compareStrategies(base, token, rounds) {
  const output = document.querySelector("pre");
  const rows = [];
  const stats = () => fetch("/stats", { cache: "no-store" }).then(r => r.json());
  const range = n => Array.from({ length: n }, (_, i) => i);
  const check = (condition, reason) => { if (!condition) throw Error(reason); };
  const pool = async (jobs, slots, work) => {
    let i = 0;
    await Promise.all(range(Math.min(slots, jobs.length)).map(async () => {
      while (i < jobs.length) await work(jobs[i++]);
    }));
  };
  const original = range(1000);
  const shuffled = [...original];
  let seed = 17;
  for (let i = shuffled.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const removed = shuffled.filter(id => id % 100 !== 42);
  const added = [...removed.slice(0, 120), ...range(20).map(i => i + 1000), ...removed.slice(120)];
  // 1020 is a new revision of logical file 17. IDs in the URL identify actual bytes.
  const logical = id => id === 1020 || id === 1041 ? 17 : id;
  const edited = added.map(id => id === 17 ? 1020 : id);
  const modes = ["stable", "misses", "hybrid", "hybrid-8MiB", "adaptive"];
  const lifecycle = [];
  let runId = Date.now() * 100;
  const plan = (mode, ids) => {
    if ((mode.startsWith("hybrid") || mode === "adaptive") && ids.length <= 6) return ids.map(id => [id]);
    if (mode === "misses" || mode === "adaptive") {
      return range(Math.ceil(ids.length / 24)).map(i => ids.slice(i * 24, i * 24 + 24));
    }
    // Stable fixture buckets: logical IDs emulate persistent file slots, not
    // indexes in the current view. Never request unseen members of a bucket.
    const buckets = new Map();
    for (const id of ids) {
      const key = Math.floor(logical(id) / 24);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(id);
    }
    return [...buckets.values()].map(group => group.sort((a, b) => logical(a) - logical(b)));
  };

  for (let round = 0; round < rounds; round++) {
    for (let m = 0; m < modes.length; m++) {
      const mode = modes[(m + round) % modes.length];
      const run = ++runId;
      const limit = mode === "stable" ? 0 : mode === "hybrid-8MiB" ? 8 : 2;
      const budget = limit * 1024 * 1024;
      const cache = new Map();
      let bytes = 0;
      const remember = (id, blob) => {
        if (!budget) return;
        const key = logical(id);
        bytes -= cache.get(key)?.blob.size ?? 0;
        cache.delete(key);
        cache.set(key, { id, blob });
        bytes += blob.size;
        while (bytes > budget) {
          const oldest = cache.keys().next().value;
          bytes -= cache.get(oldest).blob.size;
          cache.delete(oldest);
        }
      };
      const request = async (ids, signal) => {
        const response = await fetch(`${base}/set/${ids.join(",")}?run=${run}`, {
          signal, headers: { Authorization: `Bearer ${token}` },
        });
        check(response.ok, `request ${response.status}`);
        const data = await response.arrayBuffer();
        const view = new DataView(data);
        let offset = ids.length === 1 ? 0 : ids.length * 4;
        const images = ids.map((id, i) => {
          const length = ids.length === 1 ? data.byteLength : view.getUint32(i * 4, true);
          check(length >= 8 && offset + length <= data.byteLength && view.getUint16(offset + 6) === id, "wrong file or revision");
          // A thumbnail in the LRU must not keep an entire batch's backing store alive.
          const blob = new Blob([new Uint8Array(data, offset, length)], { type: "image/jpeg" });
          offset += length;
          return { id, blob };
        });
        check(offset === data.byteLength, "invalid batch length");
        return images;
      };
      const measure = async (scenario, ids, retained = new Set()) => {
        const before = await stats();
        const start = performance.now();
        const hits = [], missing = [], decoded = new Set();
        const needed = ids.filter(id => !retained.has(id));
        // Avoid fragmenting reusable HTTP batches with partial LRU hits. The
        // threshold is an experiment, not a production tuning recommendation.
        const dense = mode === "adaptive" && needed.length > 96;
        for (const id of needed) {
          const entry = dense ? undefined : cache.get(logical(id));
          if (entry?.id === id) hits.push(entry);
          else missing.push(id);
        }
        const decode = async ({ id, blob }) => {
          const image = await createImageBitmap(blob);
          const ok = image.width === 320 && image.height === 200;
          image.close();
          check(ok && !decoded.has(id), "invalid or duplicate decode");
          decoded.add(id);
          if (!dense) remember(id, blob);
        };
        await pool(hits, 6, decode);
        const groups = plan(dense ? "stable" : mode, missing);
        const singles = groups.every(group => group.length === 1);
        await pool(groups, singles ? 6 : 2, async group => pool(await request(group), 3, decode));
        const ms = performance.now() - start;
        check(ids.every(id => retained.has(id) || decoded.has(id)), "incomplete view");
        check(bytes <= budget, "cache overflow");
        const after = await stats();
        const row = { mode, round, scenario, ms, hits: hits.length, missing: missing.length, requests: groups.length, bytes };
        for (const key in before) row[key] = after[key] - before[key];
        rows.push(row);
        output.textContent = `${rows.length} samples: ${mode} ${scenario}`;
      };
      // Reopens have no live renderer files. Browser HTTP cache and bounded
      // per-file LRU survive. The last cases separately model a mounted canvas.
      await measure("cold", original);
      await measure("reopen", original);
      await measure("shuffle", shuffled);
      await measure("remove10", removed);
      await measure("insert20", added);
      await measure("revision", edited);
      const revised = edited.map(id => id === 1020 ? 1041 : id);
      await measure("live-revision", revised, new Set(edited));
      await measure("live-insert20", [...revised, ...range(20).map(i => i + 1021)], new Set(revised));
      let visible = new Set();
      for (const [step, ids] of [revised.slice(0, 60), revised.slice(5, 65), revised.slice(10, 70),
        revised.slice(20, 40), revised.slice(5, 65), revised.slice(0, 60)].entries()) {
        await measure(`viewport-${step}`, ids, visible);
        visible = new Set(ids);
      }

      // Delay delivery of a real batch across A -> B -> reopened A, then
      // abort another request on close. This tests the prototype, not Electron.
      cache.clear();
      bytes = 0;
      const old = { project: "A" };
      let current = old;
      const published = [];
      const deliver = (owner, images) => {
        if (current !== owner) return;
        for (const { id, blob } of images) {
          remember(id, blob);
          published.push([owner.project, id]);
        }
      };
      const late = request(plan(mode, original)[0]);
      current = { project: "B" };
      deliver(current, await request([18]));
      current = { project: "A" };
      deliver(old, await late);
      const controller = new AbortController();
      const pending = request(plan(mode, shuffled)[0], controller.signal);
      current = null;
      controller.abort();
      const aborted = await pending.then(() => false, error => error.name === "AbortError");
      check(aborted && JSON.stringify(published) === '[["B",18]]' && !cache.has(17), "stale publication");
      lifecycle.push({ mode, round, aborted, published });
    }
  }
  output.textContent = JSON.stringify({ rows, lifecycle });
  document.title = "Complete";
}
