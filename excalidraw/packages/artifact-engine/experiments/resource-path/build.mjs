import { execFileSync } from "node:child_process";
import { cpSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const blood = process.env.BLOOD || "blood";
const rustc = process.env.RUSTC || "rustc";
const target = "wasm32-unknown-unknown";
const run = (bin, args, options = {}) =>
  execFileSync(bin, args, { encoding: "utf8", timeout: 90000, ...options }).trim();

export function buildGuests(dir, median) {
  const host = run(rustc, ["-vV"]).match(/^host: (.+)$/m)[1];
  const linker = join(
    run(rustc, ["--print", "sysroot"]),
    "lib/rustlib",
    host,
    "bin/gcc-ld/wasm-ld"
  );
  const env = { ...process.env, BLOOD_WASM_LD: process.env.BLOOD_WASM_LD || linker };
  const guests = {};
  console.log(
    process.platform,
    process.arch,
    process.version,
    run(rustc, ["-V"]),
    run(blood, ["--version"])
  );
  for (const name of ["blood", "rust"]) {
    const file = join(dir, name + ".wasm");
    const times = [];
    for (let round = 0; round < 3; round++) {
      const cwd = join(dir, "blood-" + round);
      if (name === "blood") cpSync(join(import.meta.dirname, "blood"), cwd, { recursive: true });
      const start = performance.now();
      if (name === "blood") {
        run(
          blood,
          [
            "build",
            "probe.main",
            "--release",
            "--opt",
            "3",
            "--target",
            target,
            "--emit",
            "cdylib",
            "-o",
            file,
          ],
          { cwd, env }
        );
      } else {
        run(
          rustc,
          [
            "--edition=2024",
            "--crate-type=cdylib",
            "--target",
            target,
            "-C",
            "opt-level=3",
            "-C",
            "panic=abort",
            "-C",
            "strip=symbols",
            "probe.rs",
            "-o",
            file,
          ],
          { cwd: import.meta.dirname }
        );
      }
      times.push(performance.now() - start);
    }
    const bytes = readFileSync(file);
    console.log(name, {
      buildMs: median(times),
      bytes: bytes.length,
      gzip: gzipSync(bytes).length,
    });
    guests[name] = file;
  }
  return guests;
}
