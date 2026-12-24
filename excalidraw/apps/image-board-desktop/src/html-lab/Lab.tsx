import React, { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { LineIcon } from "../shell/CoreStudioIcons";
import { examples, type Page } from "./pages";
import {
  typescriptScheduler,
  rustScheduler,
  type Scheduler,
} from "./scheduler";
import { decodePressure, type Pressure, type Policy } from "./residency";
import { Stage, type StageApi } from "./Stage";
import { summarize } from "./model";
import "../styles/designTokens.css";
import "./lab.css";

const icons = {
  fit: <path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5" />,
  grid: <path d="M4 4h6v6H4zm10 0h6v6h-6zM4 14h6v6H4zm10 0h6v6h-6z" />,
  load: <path d="M3 7V5h7l2 2h9v12H3zm9 3v6m-3-3h6" />,
  compare: <path d="M3 5h7v14H3zm11 0h7v14h-7z" />,
  hand: (
    <path d="M8 12V5a1.5 1.5 0 0 1 3 0v6-8a1.5 1.5 0 0 1 3 0v8-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-7 7c-3 0-5-2-7-5l-3-5q-.3-3 2-2z" />
  ),
  cursor: <path d="M5 3l15 10-7 1-4 7Z" />,
  pulse: <path d="M2 13h5l3-10 4 18 3-11 2 3h3" />,
  play: <path d="M6 4l13 8-13 8Z" fill="currentColor" />,
};
function Icon({ name }: { name: keyof typeof icons }) {
  return <LineIcon size={17}>{icons[name]}</LineIcon>;
}
type Result = NonNullable<ReturnType<typeof summarize>> & {
  label: string;
  peak: number;
  long: number;
};
const renderers = { scene: "逐页变换", world: "容器变换", smooth: "合成优化" };
type Renderer = keyof typeof renderers;
const pressureNames = {
  normal: "正常",
  warning: "紧张",
  critical: "严重",
  unknown: "未知",
};
const backends = { original: "原版 TS", ts: "批量 TS", rust: "Rust WASM" };
type Backend = keyof typeof backends;
const duration = 8000;
const counts = [2, 4, 12, 30, 60, 100];
// Profiling is opt-in. Keep React instrumentation out of the A/B timing runs.
function Lab({
  port,
  trace,
}: {
  port?: number;
  trace?: { reactMs: number; commits: number; cameraMs: number };
}) {
  const stage = useRef<StageApi>(null);
  const root = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [engine, setEngine] = useState<{ id: Backend; impl?: Scheduler }>({
    id: "original",
  });
  const [renderer, setRenderer] = useState<Renderer>("scene");
  const [loading, setLoading] = useState(false);
  const [local, setLocal] = useState<Page[]>([]);
  const [batch, setBatch] = useState(0);
  const [preset, setPreset] = useState("mix");
  const [count, setCount] = useState(4);
  const [width, setWidth] = useState(1200);
  const [policy, setPolicy] = useState<Policy>("auto");
  const [source, setSource] = useState<"system" | Exclude<Pressure, "unknown">>(
    "system",
  );
  const [system, setSystem] = useState<Pressure>("unknown");
  const pressure = source === "system" ? system : source;
  const pressureLabel =
    (source === "system" ? "系统 · " : "模拟 · ") + pressureNames[pressure];
  useEffect(() => {
    if (policy !== "adaptive" || source !== "system") return;
    const win = root.current!.ownerDocument.defaultView!;
    let stopped = false,
      timer = 0;
    let controller: AbortController;
    const read = async () => {
      controller = new AbortController();
      const timeout = win.setTimeout(() => controller.abort(), 1800);
      let next: Pressure = "unknown";
      try {
        const res = await win.fetch("/__html-lab/pressure", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (res.ok) next = decodePressure((await res.json()).level);
      } catch {
        /* Missing sensors fall back to timed eviction. */
      } finally {
        win.clearTimeout(timeout);
      }
      if (stopped) return;
      setSystem(next);
      timer = win.setTimeout(read, 2000);
    };
    void read();
    return () => {
      stopped = true;
      controller.abort();
      win.clearTimeout(timer);
      setSystem("unknown");
    };
  }, [policy, source]);
  const [zoom, setZoom] = useState(0);
  const [picks, setPicks] = useState<number[]>([]);
  const [hand, setHand] = useState(false);
  const [help, setHelp] = useState(false);
  const [message, setMessage] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [showResults, setShowResults] = useState(false);
  const [live, setLive] = useState<ReturnType<typeof summarize>>(null);
  const [stats, setStats] = useState({ visible: 0, mounted: 0, ready: 0 });
  const [progress, setProgress] = useState<number | null>(null);
  const test = useRef<{
    label: string;
    start: number;
    requested: number;
    count: number;
    prev: number;
    frames: number[];
  } | null>(null);
  const running = progress !== null;
  const changeBackend = useCallback(async (id: Backend) => {
    if (id !== "rust") {
      setEngine({ id, impl: id === "ts" ? typescriptScheduler() : undefined });
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/html-lab-build/scheduler.wasm", {
        cache: "no-store",
      });
      if (!res.ok) throw new Error("Missing WASM");
      const impl = await rustScheduler(await res.arrayBuffer());
      setEngine({ id, impl });
    } catch {
      setMessage(
        "Rust 模块未加载，调度器未切换。请先运行 scripts/build-html-scheduler.mjs。",
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    const params = new URL(root.current!.ownerDocument.URL).searchParams;
    const mode = params.get("scheduler");
    if (params.get("policy") === "adaptive") setPolicy("adaptive");
    const view = params.get("renderer");
    if (view === "world" || view === "smooth") setRenderer(view);
    if (mode === "ts" || mode === "rust") void changeBackend(mode);
  }, [changeBackend]);
  const pages = React.useMemo(
    () =>
      preset === "local"
        ? local
        : preset === "mix"
        ? examples
        : [examples[Number(preset)]],
    [local, preset],
  );
  const pick = useCallback(
    (i: number) =>
      setPicks((a) =>
        a.includes(i) ? a.filter((n) => n !== i) : [...a.slice(-1), i],
      ),
    [],
  );
  const reset = () => {
    stage.current?.reset();
    setPicks([]);
    setHand(false);
  };
  const stop = useCallback(() => {
    test.current = null;
    setProgress(null);
    stage.current?.tour(0);
  }, []);
  const begin = () => {
    if (test.current) {
      stop();
      return;
    }
    reset();
    setShowResults(false);
    setHelp(false);
    setMessage("");
    const name =
      preset === "mix"
        ? "混合"
        : preset === "local"
        ? "本地"
        : pages[0].name.split(" ")[0];
    test.current = {
      label:
        backends[engine.id] +
        " · " +
        renderers[renderer] +
        " · " +
        (port ? "独立来源 · " : "") +
        name +
        " × " +
        count +
        " · " +
        width +
        "px · " +
        (policy === "adaptive"
          ? "动态 · " + pressureLabel
          : policy === "auto"
          ? "按需"
          : "常驻"),
      requested: root.current!.ownerDocument.defaultView!.performance.now(),
      count,
      start: 0,
      prev: 0,
      frames: [],
    };
    setProgress(0);
  };

  useEffect(() => {
    const doc = root.current!.ownerDocument,
      win = doc.defaultView!;
    let request = 0,
      previous = 0,
      tick = 0;
    const samples: number[] = [];
    const animate = (now: number) => {
      if (previous > 0) samples.push(now - previous);
      previous = now;
      if (now - tick >= 650) {
        setLive(summarize(samples));
        samples.length = 0;
        tick = now;
        const status = stage.current?.stats();
        if (status) setStats(status);
      }
      const run = test.current;
      if (run) {
        // Wait for the actual frame count and a warm-up interval before sampling.
        if (!run.start) {
          if (stage.current?.stats().ready === run.count) run.start = now + 700;
          else if (now - run.requested > 15000) {
            stop();
            setMessage("仍有页面未加载完成，请检查页面后再试。");
          }
        } else if (now >= run.start) {
          if (!run.prev && trace) {
            trace.reactMs = trace.cameraMs = trace.commits = 0;
            win.performance.mark("lab-start");
          }
          if (run.prev) run.frames.push(now - run.prev);
          run.prev = now;
          const t = Math.min(1, (now - run.start) / duration);
          const before = trace ? win.performance.now() : 0;
          stage.current?.tour(t);
          if (trace) trace.cameraMs += win.performance.now() - before;
          setProgress(1 + Math.floor(t * 99));
          if (t === 1) {
            const summary = summarize(run.frames);
            if (trace)
              win.performance.mark("lab-end", {
                detail: { ...trace, frames: run.frames.length },
              });
            if (summary)
              setResults((prev) =>
                [
                  {
                    label: run.label,
                    ...summary,
                    peak: Math.round(Math.max(...run.frames) * 10) / 10,
                    long: run.frames.filter((dt) => dt > 49).length,
                  },
                  ...prev,
                ].slice(0, 10),
              );
            stop();
            setShowResults(true);
          }
        }
      }
      request = win.requestAnimationFrame(animate);
    };
    const visibility = () => {
      previous = 0;
      samples.length = 0;
      if (doc.hidden && test.current) {
        stop();
        setMessage("测试已中止，请保持标签页可见。");
      }
    };
    doc.addEventListener("visibilitychange", visibility);
    request = win.requestAnimationFrame(animate);
    return () => {
      win.cancelAnimationFrame(request);
      doc.removeEventListener("visibilitychange", visibility);
    };
  }, [stop, trace]);
  const load = async (files: FileList | null) => {
    if (!files?.length || running) return;
    const list = Array.from(files);
    if (list.reduce((total, file) => total + file.size, 0) > 96 * 1024 * 1024) {
      setMessage("一次最多打开 96 MiB 的网页，请分批测试。");
      return;
    }
    if (
      list.length > 100 ||
      list.some((f) => !/[.]html?$/i.test(f.name) || f.size > 32 * 1024 * 1024)
    ) {
      setMessage("请选择最多 100 份单文件 HTML，每份不超过 32 MiB。");
      return;
    }
    try {
      const loaded = await Promise.all(
        list.map(async (f) => ({ name: f.name, source: await f.text() })),
      );
      if (test.current) return;
      setBatch((v) => v + 1);
      setLocal(loaded);
      setCount(loaded.length);
      setPreset("local");
      setPicks([]);
      setShowResults(false);
      setMessage("已在本页打开。仅支持内联资源，刷新后需重新选择文件。");
    } catch {
      setMessage("读取 HTML 失败，请检查文件。");
    }
  };
  useEffect(() => {
    if (message) {
      const t = setTimeout(() => setMessage(""), 5000);
      return () => clearTimeout(t);
    }
  }, [message]);
  return (
    <div
      ref={root}
      className="image-board-app html-lab"
      data-origin={port ? "isolated" : "opaque"}
      data-theme="light"
      data-scheduler={engine.id}
      data-renderer={renderer}
      data-policy={policy}
      data-pressure={policy === "adaptive" ? pressure : undefined}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void load(e.dataTransfer.files);
      }}
    >
      <header className="lab-top">
        <div className="lab-brand">
          <i />
          {port ? "HTML Lab · 独立来源" : "HTML Canvas Lab"}
        </div>
        <fieldset disabled={running || loading}>
          <select
            aria-label="渲染方式"
            title="切换画布渲染方式，保留网页状态"
            value={renderer}
            onChange={(e) => setRenderer(e.target.value as Renderer)}
          >
            {Object.entries(renderers).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
          <select
            aria-label="可见性调度"
            title="切换可见性调度实现，不重载网页"
            value={engine.id}
            onChange={(e) => void changeBackend(e.target.value as Backend)}
          >
            {Object.entries(backends).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
          <select
            aria-label="样例类型"
            value={preset}
            onChange={(e) => {
              const mode = e.target.value;
              setPreset(mode);
              setPicks([]);
              if (mode === "local") setCount(local.length);
              else if (preset === "local") setCount(4);
            }}
          >
            <option value="mix">混合样例</option>
            {examples.map((item, i) => (
              <option key={i} value={i}>
                {item.name}
              </option>
            ))}
            {local.length > 0 && <option value="local">本地文件</option>}
          </select>
          <select
            aria-label="网页数量"
            value={count}
            onChange={(e) => {
              setCount(+e.target.value);
              setPicks([]);
            }}
          >
            {[...new Set([...counts, 1, count])]
              .sort((a, b) => a - b)
              .map((n) => (
                <option key={n} value={n}>
                  {n} 页
                </option>
              ))}
          </select>
          <select
            aria-label="网页视口"
            title="改变网页排版宽度，会重新加载页面"
            value={width}
            onChange={(e) => setWidth(+e.target.value)}
          >
            {[960, 1200, 1440, 1920].map((n) => (
              <option key={n} value={n}>
                {n} px
              </option>
            ))}
          </select>
          <button
            title="打开可信的单文件 HTML，内联脚本会在沙箱里执行"
            onClick={() => file.current?.click()}
          >
            <Icon name="load" />
            打开 HTML
          </button>
          <input
            hidden
            ref={file}
            type="file"
            multiple
            accept=".html,.htm"
            onChange={(e) => {
              void load(e.target.files);
              e.target.value = "";
            }}
          />
        </fieldset>
        <div className="lab-end">
          <button
            className="lab-help"
            aria-label="操作说明"
            onClick={() => {
              setHelp(!help);
              setShowResults(false);
            }}
          >
            ?
          </button>
          <button
            className="primary"
            disabled={loading}
            title="8 秒固定镜头测试，将重新排列网页"
            onClick={begin}
          >
            <Icon name={running ? "pulse" : "play"} />
            {running
              ? progress
                ? "停止 " + progress + "%"
                : "停止预热"
              : "性能测试"}
          </button>
        </div>
      </header>
      <Stage
        key={preset + "-" + count + "-" + width + "-" + batch}
        ref={stage}
        port={port}
        scheduler={engine.impl}
        grouped={renderer !== "scene"}
        smooth={renderer === "smooth"}
        {...{
          pages,
          count,
          width,
          policy,
          pressure,
          hand,
          testing: running,
          picks,
          pick,
          setZoom,
        }}
      />
      {running && (
        <div className="lab-progress" style={{ width: progress + "%" }} />
      )}
      <footer className="lab-bottom">
        <fieldset disabled={running}>
          <button
            aria-pressed={!hand}
            title="直接操作网页"
            aria-label="指针"
            onClick={() => setHand(false)}
          >
            <Icon name="cursor" />
          </button>
          <button
            aria-pressed={hand}
            title="拖动画布（空格）"
            aria-label="抓手"
            onClick={() => setHand(true)}
          >
            <Icon name="hand" />
          </button>
          <button title="重排所有页面并适应画布" onClick={reset}>
            <Icon name="grid" />
            重排
          </button>
          <button
            title="在网页标题左侧选择两页"
            onClick={() => {
              if (picks.length === 2) stage.current?.compare();
              else setMessage("点击两个网页标题左侧的编号，再点并排对比。");
            }}
          >
            <Icon name="compare" />
            并排对比{picks.length ? " " + picks.length + "/2" : ""}
          </button>
        </fieldset>
        <fieldset className="lab-zoom" disabled={running}>
          <button
            aria-label="缩小"
            onClick={() => stage.current?.zoom(1 / 1.25)}
          >
            −
          </button>
          <button
            className="lab-scale"
            title="实际大小"
            onClick={() => stage.current?.zoom(0)}
          >
            {zoom}%
          </button>
          <button aria-label="放大" onClick={() => stage.current?.zoom(1.25)}>
            ＋
          </button>
          <button
            title="适应全部（1）"
            aria-label="适应全部"
            onClick={() => stage.current?.fit()}
          >
            <Icon name="fit" />
          </button>
        </fieldset>
        <div className="lab-end">
          <select
            disabled={running}
            aria-label="运行策略"
            value={policy}
            onChange={(e) => setPolicy(e.target.value as Policy)}
          >
            <option value="auto">按需运行</option>
            <option value="all">全部常驻</option>
            <option value="adaptive">动态回收</option>
          </select>
          {policy === "adaptive" && (
            <select
              aria-label="内存压力"
              disabled={running}
              title="跟随本机内存压力，或仅在 Lab 模拟压力。压力未知时按时回收。"
              value={source}
              onChange={(e) => setSource(e.target.value as typeof source)}
            >
              <option value="system">系统 · {pressureNames[system]}</option>
              <option value="normal">模拟 · 正常</option>
              <option value="warning">模拟 · 紧张</option>
              <option value="critical">模拟 · 严重</option>
            </select>
          )}
          <button
            className="lab-meter"
            aria-label="性能记录"
            title="可见 / 已挂载 · 每秒帧数 · P95 帧间隔"
            onClick={() => {
              setShowResults(!showResults);
              setHelp(false);
            }}
          >
            <span>
              {stats.visible} 可见 · {stats.mounted} 挂载
            </span>
            <i className={live && live.p95 > 32 ? "slow" : ""} />
            {live?.fps ?? "–"} FPS <span>{live?.p95 ?? "–"} ms</span>
          </button>
        </div>
      </footer>
      {message && (
        <div className="lab-message" role="status">
          {message}
        </div>
      )}
      {help && (
        <aside className="instructions">
          <button aria-label="关闭说明" onClick={() => setHelp(false)}>
            ×
          </button>
          <b>画布操作</b>
          <p>
            触控板捏合或 ⌘ / Ctrl +
            滚轮缩放，双指滚动平移。按住空格或使用抓手，可从网页上拖动画布。
          </p>
          <p>
            拖动标题移动网页，双击标题聚焦或返回。点击两页的编号，再选「并排对比」。按
            1 查看全局。
          </p>
          <p>
            直接点击网页操作，Esc 退出焦点。可打开或拖入可信的单文件
            HTML，依赖需内联，脚本会执行。切换样例、数量和视口会重载网页。
          </p>
          <p>
            「按需运行」会在离屏约 2
            秒后释放未操作的网页。合成优化会等画布停稳再分批释放。已操作的页面保留运行状态。测试会先重排全部网页。
          </p>
          <p>
            「动态回收」保留可见、已操作和选中对比的页面。系统正常时离屏 8
            秒后保留最近或邻近的 8 页，紧张时缩至 2
            页，严重时立即分批清理其余离屏页。压力未知时按 2.2
            秒回收。模拟只影响当前 Lab。
          </p>
        </aside>
      )}
      {showResults && (
        <aside className="reports">
          <button aria-label="关闭记录" onClick={() => setShowResults(false)}>
            ×
          </button>
          <b>性能记录</b>
          <p>
            当前已加载 {stats.ready} / {count} 页 · 帧间隔超过 32 ms 的占比{" "}
            {live?.slow ?? "–"}%
          </p>
          {results.length ? (
            <table>
              <thead>
                <tr>
                  <th>最近 10 次</th>
                  <th>FPS</th>
                  <th>P95</th>
                  <th>慢帧</th>
                  <th>最长</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r, i) => (
                  <tr key={i} data-long={r.long}>
                    <td>{r.label}</td>
                    <td>{r.fps}</td>
                    <td>{r.p95} ms</td>
                    <td>{r.slow}%</td>
                    <td>{r.peak} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p>
              点击「性能测试」，预热完成后自动缩放、平移 8
              秒。换一组网页数量即可对比。
            </p>
          )}
          <p>
            统计前台画布的动画帧回调间隔。P95 越低越好，慢帧指超过 32
            ms。记录只保留在当前标签页。
          </p>
        </aside>
      )}
    </div>
  );
}
if (import.meta.env.DEV) {
  const host = document.getElementById("root")!;
  const root = createRoot(host);
  const url = new URL(host.ownerDocument.URL);
  const port =
    url.searchParams.get("origin") === "isolated"
      ? Number(
          host.ownerDocument.querySelector<HTMLMetaElement>(
            'meta[name="lab-origin-port"]',
          )?.content,
        )
      : undefined;
  if (
    port !== undefined &&
    (url.origin !== "http://127.0.0.1:5198" ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535 ||
      port === 5198)
  ) {
    host.textContent =
      "独立来源服务不可用，请通过 http://127.0.0.1:5198 打开 Lab。";
  } else if (url.searchParams.has("profile")) {
    const trace = { reactMs: 0, commits: 0, cameraMs: 0 };
    root.render(
      <React.Profiler
        id="lab"
        onRender={(_id, _phase, ms) => {
          trace.reactMs += ms;
          trace.commits++;
        }}
      >
        <Lab port={port} trace={trace} />
      </React.Profiler>,
    );
  } else root.render(<Lab port={port} />);
}
