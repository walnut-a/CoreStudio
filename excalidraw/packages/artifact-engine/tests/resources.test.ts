import { expect, it } from "vitest";
import {
  createResourceMapper,
  localResourcePath,
  presentationHeaders,
  withPreviewStorage,
} from "../src/server";

const map = createResourceMapper({
  image: (ext) => ext === ".png",
  font: (ext) => ext === ".woff",
  maxStyleBytes: 128,
  error: (code) => new Error(code),
});
it("rewrites authorized references without widening the document root", () => {
  const page =
    '<!doctype html><img src="a.png"><link rel="stylesheet" href="css/main.css"><script>const text="a.png"</script>';
  expect(map.mapHtmlResources(page, (s) => "/x/" + s)).toBe(
    page.replace('src="', 'src="/x/').replace('href="', 'href="/x/'),
  );
  expect(
    map.mapStyleUrls("a{background:url('../a.png')}", "css/main.css", (s) => "/x/" + s),
  ).toContain("/x/a.png");
  for (const name of [
    "../../secret",
    "%2e%2e/%2e%2e/a",
    "https://example.test",
    "/img.png",
    "a%5Cb",
    ".env",
  ]) {
    expect(localResourcePath(name, "css/main.css")).toBeNull();
  }
  expect(() => map.mapStyleUrls("div{background:url(a.png)}".repeat(20), "", (s) => s)).toThrow(
    "style-size",
  );
});
it("keeps the doctype and blocks network access in dedicated previews", () => {
  const input = Buffer.from("<!DOCTYPE html><html><head><title>样例</title>");
  expect(withPreviewStorage(input).toString()).toMatch(/^<!DOCTYPE html><html><head><script>/);
  expect(presentationHeaders["Content-Security-Policy"]).toContain("connect-src 'none'");
});
