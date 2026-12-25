// Only canonical parent paths, as supplied by the host. No real project files.
import assert from "node:assert/strict";

const parent = "src/pages/index.tsx";
const examples = [
  ["../data.json", parent, "src/data.json"],
  ["../../images/%E6%9D%BE%E7%9F%B3%E7%BB%BF.png?v=2", parent, "images/松石绿.png"],
  ["./组件/📻.tsx#id", "", "组件/📻.tsx"],
  ["a/%2F/b", "", null],
  ["%2e%2e/top", "app.js", null],
  ["./.env", parent, null],
  ["a%00b", "", null],
  ["a\ud800b", "", "a\ud800b"],
  ["../x", "odd\udfff/index.ts", "x"],
  ["%EF%BB%BFdemo.css", "", "\ufeffdemo.css"],
  ["%FF", "", null],
  ["a/..", "", null],
  ["./", parent, null],
  ["./x%23y", "", "x#y"],
  ["#only", parent, null],
  ["C:/demo", parent, null],
  ["file:///private/document.html", "", null],
  ["https://example.invalid/a", "", null],
  ["../a%5cb", parent, null],
  ["/root", parent, null],
  ["空".repeat(1024), "", "空".repeat(1024)],
  ["a".repeat(1025), "", null],
  ["a".repeat(1024), parent, null],
];

export function verify(resolve, reference) {
  for (const [source, base, expected] of examples) {
    assert.equal(resolve(source, base), expected, JSON.stringify([source, base]));
  }
  const segments = [
    "",
    "img",
    "现场",
    "x 1",
    "%3F",
    "..",
    ".",
    ".git",
    "%2e%2e",
    "%2f",
    "%5c",
    "%01",
    "%",
    "🎛",
    "a:b",
  ];
  let count = examples.length;
  for (const base of ["", parent, "素材/🎨.css"]) {
    for (const a of segments)
      for (const b of segments)
        for (const c of segments) {
          const source = a + "/" + b + "/" + c + "?v=1";
          assert.equal(
            resolve(source, base),
            reference(source, base),
            JSON.stringify([source, base])
          );
          count++;
        }
  }
  return count;
}

// Ordinary document references mixed with paths from nested modules and CSS.
export const manifest = Array.from(
  { length: 256 },
  (_, i) =>
    [
      ["./images/cover-" + i + ".jpg", ""],
      ["../palette/" + i + ".json", "src/cards/radio.tsx"],
      ["./icons/收音机-" + i + ".svg#front", "ui/style.css"],
      ["./view-" + i + ".js", "src/app.mjs"],
      ["../img/%E9%9B%BE%E8%93%9D-" + i + ".webp?v=4", "styles/card.css"],
      ["../../fonts/inter-" + i + ".woff2", "ui/css/editor.css"],
      ["../../../../../outside", parent],
      ["./parts/card-" + i + ".tsx", "src/index.tsx"],
    ][i % 8]
);
