import { getLocalizedContent } from "./integrations-content.mjs?v=20261203-1";
const content = getLocalizedContent(document.body.dataset.locale);
const copyStatus = document.querySelector("[data-copy-status]");

const copyText = async (value) => {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {
      // Some embedded browsers expose the Clipboard API but deny writes.
      // Continue with the same-page fallback instead of leaving the button inert.
    }
  }
  const field = document.createElement("textarea");
  field.value = value;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.append(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  if (!copied) {
    throw new Error("Clipboard write was rejected.");
  }
};

document.querySelectorAll("[data-copy-target]").forEach((button) => {
  button.addEventListener("click", async () => {
    const target = document.querySelector(button.dataset.copyTarget);
    if (!target) {
      return;
    }
    const original = button.textContent;
    try {
      await copyText(target.textContent.trim());
      button.textContent = content.labels.copied;
      if (copyStatus) {
        copyStatus.textContent = content.labels.copied;
      }
      window.setTimeout(() => {
        button.textContent = original;
      }, 1600);
    } catch {
      button.focus();
    }
  });
});

const sectionLinks = [...document.querySelectorAll("[data-section-link]")];
const sections = sectionLinks
  .map((link) => document.querySelector(link.getAttribute("href")))
  .filter(Boolean);

if ("IntersectionObserver" in window) {
  const observer = new IntersectionObserver(
    (entries) => {
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (!visible) {
        return;
      }
      sectionLinks.forEach((link) => {
        const isCurrent = link.getAttribute("href") === `#${visible.target.id}`;
        link.classList.toggle("is-current", isCurrent);
        if (isCurrent) {
          link.setAttribute("aria-current", "location");
        } else {
          link.removeAttribute("aria-current");
        }
      });
    },
    { rootMargin: "-20% 0px -68%", threshold: [0, 0.25, 0.6] }
  );
  sections.forEach((section) => observer.observe(section));
}
