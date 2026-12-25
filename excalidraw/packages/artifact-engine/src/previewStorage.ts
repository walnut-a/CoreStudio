// Sandboxed pages have opaque origins. Keep preferences local to one document
// instead of granting the iframe access to the kernel's origin or persistent data.
const storageScript = Buffer.from(`<script>
(() => {
  for (const name of ["localStorage", "sessionStorage"]) {
    try {
      if (window[name]) continue;
    } catch (error) {
      if (error.name !== "SecurityError") continue;
    }
    const values = new Map();
    const storage = {
      get length() { return values.size; },
      key(index) { return Array.from(values.keys())[index >>> 0] ?? null; },
      getItem(key) { return values.get(String(key)) ?? null; },
      setItem(key, value) { values.set(String(key), String(value)); },
      removeItem(key) { values.delete(String(key)); },
      clear() { values.clear(); }
    };
    Object.defineProperty(window, name, { configurable: true, value: storage });
  }
})();
</script>`);

export const PREVIEW_PREFIX_BYTES = 16 * 1024;

// Work on the initial bytes only. Preserve the doctype (standards mode), and
// never decode/re-encode the page or buffer a large single-file application.
export function withPreviewStorage(chunk: Buffer): Buffer {
  // latin1 maps one byte to one character, including multibyte UTF-8 in comments.
  const prefix = chunk.toString("latin1", 0, PREVIEW_PREFIX_BYTES);
  const opening =
    /^(?:\xef\xbb\xbf)?(?:[\t\n\f\r ]+|<!--[\s\S]*?-->|<!doctype\s+[^>]*>|<(?:html|head)\b(?:[^"'>]|"[^"]*"|'[^']*')*>)*/i;
  const offset = opening.exec(prefix)![0].length;
  return Buffer.concat([chunk.subarray(0, offset), storageScript, chunk.subarray(offset)]);
}
