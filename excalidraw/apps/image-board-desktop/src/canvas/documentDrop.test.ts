import { describe, expect, it } from "vitest";
import type { LinkedDirectorySnapshot, LinkedFileEntry } from "../client/types";
import { linkedDocumentDrop } from "./documentDrop";

function source(...names: string[]): LinkedDirectorySnapshot {
  return {
    roots: [{ id: "r", path: "/work/提案", name: "提案", status: "ready", linked: true, fileCount: names.length }],
    files: names.map((relative, index): LinkedFileEntry => ({
      id: `doc${index}`, rootId: "r", name: relative.split("/").pop()!, relative,
      kind: relative.endsWith(".md") ? "markdown" : "html", status: "ready", listed: true,
      mimeType: "text/html", modifiedAt: 1, size: 1, revision: "1",
    })),
  };
}

describe("Finder document drops", () => {
  it("matches the exact indexed file, not another file with the same name", () => {
    const linked = source("说明.md", "v 2/说明.md");
    expect(linkedDocumentDrop(linked, "/work/提案/v 2/说明.md", false)).toBe("doc1");
    expect(linkedDocumentDrop(linked, "/work/提案副本/说明.md", false)).toBeUndefined();
    expect(linkedDocumentDrop(linked, "/work/提案/v 2\\说明.md", false)).toBeUndefined();
    linked.roots[0].path = "D:\\work\\提案";
    expect(linkedDocumentDrop(linked, "D:\\work\\提案\\v 2\\说明.md", false)).toBe("doc1");
  });

  it("prefers one explicit index or the only top-level document and never guesses among peers", () => {
    const linked = source("说明.md", "Index.HTML", "v2/one.md", "v2/images/index.html");
    expect(linkedDocumentDrop(linked, "/work/提案/", true)).toBe("doc1");
    expect(linkedDocumentDrop(linked, "/work/提案/v2", true)).toBe("doc2");
    expect(linkedDocumentDrop(source("v2/one.md"), "/work/提案", true)).toBeUndefined();
    for (const names of [["a.md", "b.html"], ["index.htm", "index.html"]]) {
      expect(() => linkedDocumentDrop(source(...names), "/work/提案", true)).toThrow("多份文档");
    }
  });

  it("does not use paused, missing, unbound or path-redacted sources", () => {
    for (const patch of [{ paused: true }, { status: "missing" }, { linked: false }, { path: undefined }]) {
      const linked = source("index.html");
      Object.assign(linked.roots[0], patch);
      expect(linkedDocumentDrop(linked, "/work/提案", true)).toBeUndefined();
      expect(linkedDocumentDrop(linked, "/work/提案/index.html", false)).toBeUndefined();
    }
  });
});
