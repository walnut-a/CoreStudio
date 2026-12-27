import { pathToFileURL } from "node:url";
import { appendFile, readFile } from "node:fs/promises";

export function checkList(models, rows, now = Date.now()) {
  if (
    !rows.length ||
    rows.some((row) => !row.id || !Array.isArray(row.output))
  ) {
    throw new Error("上游目录为空或结构已变化");
  }
  const index = new Map(rows.map((row) => [row.id, row]));
  const problems = [];
  for (const { id } of models) {
    const row = index.get(id);
    if (!row) problems.push(id + " 缺失");
    else if (!row.output.includes("image")) problems.push(id + " 无图片输出");
    else if (row.expires) {
      const end = Date.parse(row.expires);
      if (!Number.isFinite(end)) throw new Error("上游到期时间格式异常");
      if (end <= now + 30 * 86400000)
        problems.push(id + " 到期 " + row.expires);
    }
  }
  return problems;
}

async function request(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!r.ok && r.status !== 404) throw new Error("HTTP " + r.status);
  return r;
}

async function inspect(name, models) {
  if (name === "openrouter") {
    const r = await request("https://openrouter.ai/api/v1/models");
    const { data } = await r.json();
    return checkList(
      models,
      data.map((m) => ({
        id: m.id,
        output: m.architecture?.output_modalities,
        expires: m.expiration_date,
      })),
    );
  }
  if (name === "zenmux") {
    const issues = [];
    for (const vertex of [true, false]) {
      const r = await request(
        vertex
          ? "https://zenmux.ai/api/vertex-ai/v1beta/models"
          : "https://zenmux.ai/api/v1/models",
      );
      const body = await r.json();
      const subset = models.filter(
        (m) => m.adapter.startsWith("zenmux-vertex-") === vertex,
      );
      const rows = vertex
        ? body.models.map((m) => ({ id: m.name, output: m.outputModalities }))
        : body.data.map((m) => ({ id: m.id, output: m.output_modalities }));
      issues.push(...checkList(subset, rows));
    }
    return issues;
  }
  if (name === "jimeng") {
    const r = await request(
      "https://docs.volcengine.com/docs/ark/image-generation-tutorial?lang=zh",
    );
    const doc = await r.text();
    if (!doc.includes("doubao-seedream-"))
      throw new Error("无法识别火山方舟文档");
    return models
      .filter((m) => !doc.includes(m.id))
      .map((m) => m.id + " 文档未列出");
  }
  const issues = [];
  for (const { id } of models) {
    const urls = {
      fal: "https://api.fal.ai/v1/models?endpoint_id=",
      gemini: "https://ai.google.dev/gemini-api/docs/models/",
      openai: "https://developers.openai.com/api/docs/models/",
    };
    if (!urls[name]) throw new Error("尚未配置巡检地址");
    const r = await request(urls[name] + encodeURIComponent(id));
    if (r.status === 404) issues.push(id + " HTTP 404");
    else if (name === "fal") {
      const { models: list } = await r.json();
      const item = list.find((m) => m.endpoint_id === id);
      if (item?.metadata?.status !== "active")
        issues.push(id + " 未列为 active");
    } else {
      const doc = await r.text();
      if (!doc.includes(id)) issues.push(id + " 无法在文档中确认");
    }
  }
  return issues;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const catalog = JSON.parse(
    await readFile(
      new URL("../kernel/generation/builtinModelCatalog.json", import.meta.url),
      "utf8",
    ),
  );
  const lines = ["## CoreStudio 生图预置巡检 · 修订 " + catalog.revision];
  for (const [name, { models }] of Object.entries(catalog.providers)) {
    try {
      const issues = await inspect(name, models);
      lines.push(
        "- " +
          name +
          " (" +
          models.length +
          ") " +
          (issues.join("，") || "通过"),
      );
      if (issues.length) process.exitCode = 1;
    } catch (error) {
      lines.push("- " + name + " 无法核实 " + error.message);
      process.exitCode = 1;
    }
  }
  const report = lines.join("\n") + "\n";
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(process.env.GITHUB_STEP_SUMMARY, report);
}
