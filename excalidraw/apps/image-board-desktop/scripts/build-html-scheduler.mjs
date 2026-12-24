import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("../", import.meta.url));
const toolchain = process.env.LAB_RUST_TOOLCHAIN;
const rust = (...args) =>
  execFileSync("rustc", [...(toolchain ? ["+" + toolchain] : []), ...args], {
    cwd,
    stdio: "inherit",
  });
rust("--version");
mkdirSync(new URL("../html-lab-build/", import.meta.url), { recursive: true });
rust(
  "scripts/html-scheduler/scheduler.rs",
  "--target",
  "wasm32-unknown-unknown",
  "--crate-type",
  "cdylib",
  "--edition=2021",
  "-O",
  "-C",
  "strip=symbols",
  "-o",
  "html-lab-build/scheduler.wasm",
);
rust(
  "scripts/html-scheduler/native.rs",
  "--edition=2021",
  "-O",
  "-o",
  "html-lab-build/native",
);
