// Both guests run without imports. Each has two non-overlapping 8 KiB slices.
// A decoded name and the canonical parent each have at most 1024 UTF-16 units.
const capacity = 8192;
export function load(bytes, fallback) {
  const mod = new WebAssembly.Module(bytes);
  if (WebAssembly.Module.imports(mod).length) throw Error("Unexpected host import");
  const e = new WebAssembly.Instance(mod).exports;
  e.__wasm_call_ctors?.();
  const ptr = e.blood_alloc ? e.blood_alloc(capacity * 2, 16) : e.scratch();
  if (!ptr) throw Error("Scratch allocation failed");
  const input = new Uint8Array(e.memory.buffer, ptr, capacity);
  const output = new Uint8Array(e.memory.buffer, ptr + capacity, capacity);
  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  function kernel(size) {
    const n = e.resolve(ptr, size, ptr + capacity, capacity);
    if (n < 0 || n > size) throw Error("Invalid guest response");
    return n;
  }
  function resolve(source, base = "") {
    if (source.length > 1024 || base.length > 1024) return null;
    let name;
    try {
      name = decodeURIComponent(source.trim().split(/[?#]/, 1)[0]);
    } catch {
      return null;
    }
    if (!name) return null;
    const path = base.slice(0, base.lastIndexOf("/") + 1) + name;
    // TextEncoder silently replaces lone surrogates. Preserve the JS contract.
    if (!path.isWellFormed()) return fallback(source, base);
    const { read, written } = encoder.encodeInto(path, input);
    if (read !== path.length) throw Error("Input exceeded scratch space");
    const n = kernel(written);
    if (!n) return null;
    const result = decoder.decode(output.subarray(0, n));
    return result.length <= 1024 ? result : null;
  }
  return { resolve, kernel, input, memory: e.memory.buffer.byteLength };
}
