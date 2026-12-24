import type { ActivityCounts } from "../../kernel/roomActivity";
import { copy } from "./copy";

// The first non-zero counter picks the glyph. Keep every count in the description.
const priority = [
  "failed",
  "agent",
  "generating",
  "delivered",
  "completed",
] as const;

export function tabActivity(counts?: ActivityCounts) {
  if (!counts) return;
  const active = priority.filter((key) => counts[key] > 0);
  const state = active[0];
  if (!state) return;
  const labels = copy.projectNavigation;
  const text = active
    .map((key) => labels[key === "agent" ? "delivering" : key](counts[key]))
    .join(" · ");
  return { state, text };
}

const star = (
  <path
    fill="currentColor"
    d="M11.2 2.6Q12 .6 12.8 2.6C14.4 8.6 15.4 9.6 21.4 11.2Q23.4 12 21.4 12.8C15.4 14.4 14.4 15.4 12.8 21.4Q12 23.4 11.2 21.4C9.6 15.4 8.6 14.4 2.6 12.8Q.6 12 2.6 11.2C8.6 9.6 9.6 8.6 11.2 2.6Z"
  />
);
const ring = (
  <>
    <circle cx="12" cy="12" r="10" fill="currentColor" opacity=".12" />
    <circle
      cx="12"
      cy="12"
      r="9.2"
      stroke="currentColor"
      strokeWidth="1.65"
      opacity=".75"
    />
  </>
);

const glyphs = {
  agent: (
    <>
      <circle
        cx="12"
        cy="12"
        r="9.9"
        stroke="currentColor"
        strokeOpacity=".18"
        strokeWidth="1.7"
      />
      <path
        className="project-activity__orbit"
        d="M2.1 12A9.9 9.9 0 0 1 12 2.1M21.9 12A9.9 9.9 0 0 1 12 21.9"
        stroke="currentColor"
        strokeWidth="2.15"
      />
      <g transform="translate(4.2 4.2) scale(.65)">{star}</g>
    </>
  ),
  delivered: (
    <>
      <g transform="translate(-.6 2.7) scale(.88)">{star}</g>
      <g className="project-activity__glint">
        <g transform="translate(13.4 -.6) scale(.47)">{star}</g>
      </g>
    </>
  ),
  generating: (
    <g className="project-activity__wheel">
      {Array.from({ length: 10 }, (_, i) => (
        <path
          key={i}
          transform={`rotate(${i * 36} 12 12)`}
          stroke="currentColor"
          strokeOpacity={0.17 + 0.092 * i}
          strokeWidth="2.65"
          d="M12 2v4.2"
        />
      ))}
    </g>
  ),
  completed: (
    <>
      {ring}
      <path d="m7.7 12 2.9 3 5.9-6.1" stroke="currentColor" strokeWidth="2.3" />
    </>
  ),
  failed: (
    <>
      {ring}
      <path d="M12 6.8v6" stroke="currentColor" strokeWidth="2.4" />
      <circle cx="12" cy="16.8" r="1.35" fill="currentColor" />
    </>
  ),
};

export function ProjectActivity({ state }: { state: keyof ActivityCounts }) {
  return (
    <svg
      className="project-activity"
      data-state={state}
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {glyphs[state]}
    </svg>
  );
}
