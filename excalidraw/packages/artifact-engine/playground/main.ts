import type { Diagnostic } from "../src/compiler";
import { mount, type Viewer, type Viewport } from "../src/viewer";

const port = document.querySelector<HTMLMetaElement>('meta[name="preview-port"]')!.content;

const messages: Record<Diagnostic["code"], string> = {
  "missing-default": "组件缺少默认导出",
  missing: "缺少文件",
  denied: "不允许读取此依赖",
  package: "未提供这个包",
  unsupported: "暂不支持此引用",
  syntax: "脚本语法错误",
  "invalid-json": "JSON 格式错误",
  runtime: "缺少 React 运行环境",
  limit: "超过文件限制",
  compiler: "编译器不可用",
};
const select = document.querySelector("select")!;
for (const id of ["A", "B"]) {
  const article = document
    .querySelector("template")!
    .content.querySelector("article")!
    .cloneNode(true) as HTMLElement;
  document.querySelector("main")!.append(article);
  const target = article.querySelector("section")!;
  const status = article.querySelector("small")!;
  article.querySelector("b")!.textContent = id;
  const close = article.querySelector<HTMLButtonElement>('[title="关闭"]')!;
  const reload = article.querySelector<HTMLButtonElement>('[title="重新加载"]')!;
  const modes = article.querySelectorAll<HTMLButtonElement>("[data-mode]");
  let viewport: Viewport = { mode: "auto" };
  let viewer: Viewer | undefined;
  function open() {
    viewer?.dispose();
    close.title = close.ariaLabel = "关闭";
    close.textContent = "×";
    reload.disabled = false;
    status.textContent = "加载中";
    let reason = "";
    viewer = mount(target, {
      host: {
        async open(source, _placement, signal) {
          reason = "";
          const res = await fetch("/__samples/" + source.id, { signal });
          if (!res.ok) throw Error();
          const [issue]: Diagnostic[] = await res.json();
          if (issue) {
            reason = messages[issue.code] + (issue.name ? " · " + issue.name : "");
            throw Error();
          }
          const origin = "http://" + crypto.randomUUID() + ".localhost:" + port;
          return {
            url: origin + "/" + source.id,
            isolation: { kind: "dedicated", origin },
            release() {},
          };
        },
      },
      source: { id: select.value, format: "html", title: "示例 " + id },
      placement: id,
      viewport,
      input: "direct",
      onEvent(event) {
        if (event.kind === "error") status.textContent = reason || "加载失败";
        if (event.kind === "loaded") status.textContent = "已加载";
      },
    });
  }
  for (const btn of modes) {
    const mode = btn.dataset.mode!;
    btn.setAttribute("aria-pressed", String(mode === "auto"));
    btn.onclick = () => {
      for (const button of modes) button.setAttribute("aria-pressed", String(btn === button));
      viewport =
        mode === "auto" || mode === "slides" ? { mode } : { mode: "fixed", width: Number(mode) };
      viewer?.setViewport(viewport);
    };
  }
  reload.onclick = () => viewer?.reload();
  close.onclick = () => {
    if (!viewer) return open();
    viewer.dispose();
    viewer = undefined;
    status.textContent = "已关闭";
    close.title = close.ariaLabel = "打开";
    close.textContent = "+";
    reload.disabled = true;
  };
  select.addEventListener("change", open);
  open();
}
