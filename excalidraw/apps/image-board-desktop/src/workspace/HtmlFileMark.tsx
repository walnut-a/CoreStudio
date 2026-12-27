import React from "react";

// Each pair is a solid shape and a translucent layer on the same 32-unit grid.
const marks = [
  [
    "M3 6Q3 3 6 3H21L3 21Z M3 25L25 3H29V7L7 29H3Z",
    "M29 26Q29 29 26 29H11L29 11Z",
  ],
  ["M3 9L16 2L29 9V13L16 20L3 13Z", "M3 19L16 12L29 19V23L16 30L3 23Z"],
  [
    "M21 6a10 10 0 1 0 0 20a10 10 0 1 0 0-20",
    "M11 6a10 10 0 1 0 0 20a10 10 0 1 0 0-20",
  ],
  [
    "M6 4H11Q14 4 14 7V25Q14 28 11 28H6Q3 28 3 25V7Q3 4 6 4 M17 18H29V25Q29 28 26 28H17Z",
    "M17 4H26Q29 4 29 7V15H17Z",
  ],
  ["M16 2A14 14 0 1 1 2 16H16Z", "M13 2A11 11 0 0 0 2 13H13Z"],
  ["M3 27L15 4L27 27Z", "M13 27L23 10L31 27Z"],
  [
    "M3 3H16V16A13 13 0 0 1 3 3 M16 16A13 13 0 0 1 29 29H16Z",
    "M16 16A13 13 0 0 1 29 3V16Z M3 16H16A13 13 0 0 1 3 29Z",
  ],
  [
    "M3 28V16A13 13 0 0 1 29 16V28H21V16A5 5 0 0 0 11 16V28Z",
    "M14 28V16A2 2 0 0 1 18 16V28Z",
  ],
  [
    "M16 2L30 16L16 30L2 16Z M16 10L10 16L16 22L22 16Z",
    "M16 10L22 16L16 22L10 16Z",
  ],
  ["M4 28V16H10V28Z M13 28V4H19V28Z", "M22 28V10H28V28Z"],
  ["M3 4H29V11H3Z M3 14H18V21H3Z", "M21 14H29V28H21Z M3 24H18V28H3Z"],
  ["M3 4H14V28H3Z", "M17 4A12 12 0 0 1 17 28Z"],
  ["M2 16L16 2V16L2 30Z M19 16L30 5V19L19 30Z", "M16 2L30 16V30L16 16Z"],
  ["M16 2A14 14 0 0 1 30 16H2A14 14 0 0 1 16 2", "M3 19H29A14 11 0 0 1 3 19"],
  ["M2 9L14 2L26 9L14 16Z M2 12L13 19V30L2 23Z", "M16 19L27 12V23L16 30Z"],
  [
    "M3 9A6 6 0 1 1 15 9A6 6 0 1 1 3 9 M17 23A6 6 0 1 1 29 23A6 6 0 1 1 17 23",
    "M17 3H29V15H17Z M3 17H15V29H3Z",
  ],
  ["M3 4H12L20 16L12 28H3L11 16Z", "M14 4H22L30 16L22 28H14L22 16Z"],
  [
    "M2 23Q9 8 16 15T30 9V19Q23 31 16 24T2 31Z",
    "M2 13Q9 0 16 6T30 2V8Q23 20 16 13T2 21Z",
  ],
  [
    "M16 2L20 12L30 16L20 20L16 30L12 20L2 16L12 12Z",
    "M4 4L16 9L28 4L23 16L28 28L16 23L4 28L9 16Z",
  ],
  ["M3 3H29L16 16Z M3 29H29L16 16Z", "M3 6L13 16L3 26Z M29 6L19 16L29 26Z"],
  ["M3 29V16H16V3H29V29Z", "M3 3H13V13H3Z"],
  [
    "M16 2H29V15A13 13 0 0 1 16 2 M3 17H16V30A13 13 0 0 1 3 17",
    "M3 15A13 13 0 0 1 16 2V15Z M16 30V17H29A13 13 0 0 1 16 30",
  ],
  [
    "M2 16A14 14 0 0 1 30 16H23A7 7 0 0 0 9 16Z",
    "M2 18H9A7 7 0 0 0 23 18H30A14 14 0 0 1 2 18",
  ],
  ["M3 28V4H10V21H28V28Z", "M14 4H28V17H14Z"],
];

const colors = [
  "#5254d8",
  "#b05a20",
  "#0a8278",
  "#366fc7",
  "#9050b9",
  "#b34465",
  "#517b31",
  "#997019",
  "#18799d",
  "#ac4938",
  "#43735b",
  "#576480",
];

export function HtmlFileMark({
  fileKey,
  title,
}: {
  fileKey: string;
  title?: string;
}) {
  // Use the asset identity, never the display title, revision or list position.
  let hash = 2166136261;
  for (let i = 0; i < fileKey.length; i++) {
    hash = Math.imul(hash ^ fileKey.charCodeAt(i), 16777619) >>> 0;
  }
  const [solid, tint] = marks[hash % marks.length];
  const color = colors[Math.floor(hash / marks.length) % colors.length];
  return (
    <div
      className="v2-thumb v2-thumb--kind v2-thumb--html"
      style={{ "--mark-color": color } as React.CSSProperties}
    >
      <svg viewBox="0 0 32 32" fill="currentColor" role="img" aria-label="HTML">
        <path d={tint} opacity=".52" />
        <path d={solid} fillRule="evenodd" />
      </svg>
      {title && <small>{title}</small>}
    </div>
  );
}
