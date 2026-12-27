import test from "node:test";
import assert from "node:assert/strict";
import { checkList } from "./check-model-catalog.mjs";

test("目录区分缺失、临期、无图片输出与上游异常", () => {
  const models = ["ok", "missing", "expires", "text"].map((id) => ({ id }));
  const rows = [
    { id: "ok", output: ["image"] },
    { id: "expires", expires: "2026-12-28", output: ["image"] },
    { id: "text", output: ["text"] },
  ];
  assert.deepEqual(checkList(models, rows, Date.parse("2026-12-27")), [
    "missing 缺失",
    "expires 到期 2026-12-28",
    "text 无图片输出",
  ]);
  assert.throws(() => checkList(models, []));
});
