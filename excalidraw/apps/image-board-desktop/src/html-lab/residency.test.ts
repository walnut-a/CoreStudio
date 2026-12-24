import { expect, it } from "vitest";
import { chooseReleases, decodePressure } from "./residency";

const entries = Array.from({ length: 30 }, (_, id) => ({
  id,
  since: 0,
  distance: id,
}));
it("accepts macOS dispatch levels and falls back on unavailable readings", () => {
  expect([1, 2, 4, 0, undefined, 7].map(decodePressure)).toEqual([
    "normal",
    "warning",
    "critical",
    "unknown",
    "unknown",
    "unknown",
  ]);
});
it("keeps short visits warm, trims distant pages after rest and protects the nearest eight", () => {
  expect(chooseReleases(entries, "normal", 7999, 0)).toEqual([]);
  expect(chooseReleases(entries, "normal", 9000, 8990)).toEqual([]);
  expect(chooseReleases(entries, "normal", 9000, 8000)).toEqual([
    29, 28, 27, 26,
  ]);
  expect(chooseReleases(entries.slice(0, 8), "normal", 9000, 0)).toEqual([]);
});
it("uses shorter grace periods under pressure and can drain during motion only in critical state", () => {
  expect(chooseReleases(entries, "warning", 1300, 1299)).toEqual([]);
  expect(chooseReleases(entries.slice(0, 4), "warning", 1300, 0)).toEqual([
    3, 2,
  ]);
  expect(chooseReleases(entries, "critical", 100, 99)).toHaveLength(8);
  expect(chooseReleases(entries, "unknown", 2199, 0)).toEqual([]);
  expect(chooseReleases(entries, "unknown", 2300, 0)).toHaveLength(4);
});
it("orders by time offscreen before distance and never trims a fresh page", () => {
  const rows = [
    ...entries.slice(0, 8).map((row) => ({ ...row, since: 2000 })),
    { id: 8, since: 0, distance: 0 },
    { id: 9, since: 9000, distance: 100 },
  ];
  expect(chooseReleases(rows, "normal", 9500, 0)).toEqual([8]);
  expect(rows[0].id).toBe(0);
});
