import { examples, type Page } from "../../../apps/image-board-desktop/src/html-lab/pages";
import { summarize } from "../../../apps/image-board-desktop/src/html-lab/model";
import { board } from "./board";

const stage = document.querySelector("main")!;
const doc = stage.ownerDocument,
  win = doc.defaultView!;
const port = Number(
  doc.querySelector<HTMLMetaElement>('meta[name="lab-origin-port"]')?.content
);
if (
  win.location.origin !== "http://127.0.0.1:5200" ||
  !Number.isInteger(port) ||
  port < 1 ||
  port > 65535 ||
  port === 5200
) {
  stage.textContent = "请通过 http://127.0.0.1:5200 打开 Canvas Engine Lab。";
  throw Error("Missing isolated preview server");
}
const select = (id: string) => doc.querySelector<HTMLSelectElement>("#" + id)!;
const button = (id: string) => doc.querySelector<HTMLButtonElement>("#" + id)!;
const sample = select("sample"),
  count = select("count"),
  width = select("width");
const file = doc.querySelector<HTMLInputElement>("#file")!;
const history = doc.querySelector<HTMLElement>("#history")!,
  guide = doc.querySelector<HTMLElement>("#guide")!;
const test = button("test");
const label = test.querySelector("span")!;
const notice = doc.querySelector<HTMLElement>("#notice")!;
let timer = 0;
function notify(message: string) {
  win.clearTimeout(timer);
  notice.textContent = message;
  notice.hidden = false;
  timer = win.setTimeout(() => (notice.hidden = true), 3200);
}
examples.forEach((page, i) => sample.add(new win.Option(page.name, String(i))));
for (const n of [1, 2, 4, 12, 30, 60, 100]) count.add(new win.Option(n + " 页", String(n)));
count.value = "4";
let local: Page[] = [],
  current: ReturnType<typeof board>;
function refresh() {
  const pages =
    sample.value === "mix"
      ? examples
      : sample.value === "local"
      ? local
      : [examples[Number(sample.value)]];
  current?.dispose();
  current = board(stage, pages, +count.value, parseInt(width.value), port, notify);
  stage.focus({ preventScroll: true });
}
for (const input of [sample, count, width]) input.onchange = refresh;
refresh();
let loading = false;
function lock(value: boolean) {
  for (const control of doc.querySelectorAll<HTMLButtonElement | HTMLSelectElement>(
    "button:not(#test),select"
  ))
    control.disabled = value;
  test.disabled = loading;
}
async function open(files: FileList | null) {
  if (!files?.length || run || loading) return;
  const list = Array.from(files);
  if (
    list.length > 100 ||
    list.some((f) => !/\.html?$/i.test(f.name)) ||
    list.reduce((s, f) => s + f.size, 0) > 64 * 1024 * 1024
  ) {
    notify("请选取最多 100 个单文件 HTML，总大小不超过 64 MiB");
    return;
  }
  loading = true;
  lock(true);
  try {
    local = await Promise.all(
      list.map(async (f) => ({ name: f.name, source: await f.text() }))
    );
    if (!sample.querySelector('[value="local"]'))
      sample.add(new win.Option("本地文件", "local"));
    sample.value = "local";
    if (!count.querySelector('[value="' + list.length + '"]'))
      count.add(new win.Option(list.length + " 页", String(list.length)));
    count.value = String(list.length);
    refresh();
  } catch {
    notify("读取失败，请检查文件是否可用。");
  } finally {
    loading = false;
    lock(false);
  }
}
button("open").onclick = () => file.click();
file.onchange = () => {
  void open(file.files);
  file.value = "";
};
win.addEventListener("dragover", (e) => e.preventDefault());
win.addEventListener("drop", (e) => {
  e.preventDefault();
  void open(e.dataTransfer?.files ?? null);
});
button("help").onclick = () => (guide.hidden = !guide.hidden);
button("meter").onclick = () => (history.hidden = !history.hidden);
win.addEventListener("pointerdown", (e) => {
  const target = e.target as HTMLElement;
  if (!target.closest("#help,#guide")) guide.hidden = true;
  if (!target.closest("#meter,#history")) history.hidden = true;
});
win.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    history.hidden = guide.hidden = true;
    if (run) stop();
  }
});
let run: { requested: number; start: number; prev: number; frames: number[] } | undefined;
function stop() {
  run = undefined;
  label.textContent = "性能测试";
  lock(false);
  current.stop();
}
test.onclick = () => {
  if (run) return stop();
  history.hidden = guide.hidden = true;
  current.begin();
  lock(true);
  label.textContent = "停止预热";
  run = { requested: win.performance.now(), start: 0, prev: 0, frames: [] };
};
function record(frames: number[]) {
  const stats = summarize(frames);
  if (!stats) return notify("没有足够的采样帧");
  history.hidden = false;
  const table = history.querySelector("table")!;
  table.hidden = false;
  const body = table.tBodies[0];
  const row = body.insertRow(0);
  for (const text of [
    sample.selectedOptions[0].text.split(" · ")[0] +
      " × " +
      count.value +
      " · " +
      parseInt(width.value),
    stats.fps,
    stats.p95 + " ms",
    stats.slow + "%",
    Math.max(...frames).toFixed(1) + " ms",
  ])
    row.insertCell().textContent = String(text);
  if (body.rows.length > 10) body.deleteRow(-1);
}
let last = 0,
  prev = 0;
const frames: number[] = [];
function tick(now: number) {
  if (prev) frames.push(now - prev);
  prev = now;
  if (now - last >= 650) {
    const stats = summarize(frames);
    doc.querySelector("#fps")!.textContent = (stats?.fps ?? "–") + " FPS";
    button("meter").classList.toggle("slow", !!stats && stats.p95 > 32);
    doc.querySelector("#ready")!.textContent = current.ready + " / " + current.count + " 页";
    frames.length = 0;
    last = now;
  }
  if (run) {
    if (!run.start) {
      if (current.ready === current.count) run.start = now + 700;
      else if (now - run.requested > 20000) {
        stop();
        notify("仍有网页未就绪，请稍后重试。");
      }
    } else if (now >= run.start) {
      if (run.prev) run.frames.push(now - run.prev);
      run.prev = now;
      const t = Math.min(1, (now - run.start) / 8000);
      current.tick(t);
      label.textContent = "停止 " + Math.floor(t * 100) + "%";
      if (t === 1) {
        record(run.frames);
        stop();
      }
    }
  }
  win.requestAnimationFrame(tick);
}
win.requestAnimationFrame(tick);
doc.addEventListener("visibilitychange", () => {
  prev = 0;
  frames.length = 0;
  if (doc.hidden && run) {
    stop();
    notify("页面切到后台，已取消本次测量。");
  }
});
win.addEventListener("pagehide", (e) => {
  if (!e.persisted) current.dispose();
});
