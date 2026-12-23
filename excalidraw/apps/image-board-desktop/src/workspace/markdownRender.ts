import DOMPurify from "dompurify";
import { marked } from "marked";

marked.setOptions({
  gfm: true,
  breaks: true,
});

export function renderSafeMarkdown(markdown: string): string {
  const rawHtml = marked.parse(markdown || "", { async: false }) as string;
  return DOMPurify.sanitize(rawHtml, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["script", "style", "iframe", "object", "embed", "form"],
  });
}

// A short plain-text caption for exports. Keep links and embedded media inert.
export function markdownExcerpt(markdown: string): string {
  const template = document.createElement("template");
  template.innerHTML = renderSafeMarkdown(markdown.slice(0, 2048));
  template.content.querySelectorAll("br").forEach(br => br.replaceWith("\n"));
  const lines = (template.content.textContent ?? "").trim().split(/\n+/);
  const text = Array.from(lines.slice(0, 6).join(" · "));
  return text.length > 160 || lines.length > 6 ? text.slice(0, 159).join("") + "…" : text.join("");
}
