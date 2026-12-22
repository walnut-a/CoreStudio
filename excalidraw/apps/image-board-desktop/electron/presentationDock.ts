import { WebContentsView, type View, type WebContents } from "electron";
import { guardDesktopNavigation } from "./desktopNavigation";

// An HTML guest is a native sibling above the project, outside CSS stacking.
// Mirror just the project's dock in a scriptless view above it. The project
// keeps the only controls, focus, actions and theme. Never inject into a slide.
class DockLayer {
  private readonly layer = new WebContentsView({
    webPreferences: {
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      javascript: false,
    },
  });
  private readonly ready: Promise<void>;
  private bounds?: Electron.Rectangle;
  private style?: string;
  private drawing = false;
  private pending = false;

  constructor(
    private owner: WebContents,
    private parent: View,
    private kind: "controls" | "hint",
  ) {
    this.layer.setBackgroundColor("#00000000");
    const contents = this.layer.webContents;
    guardDesktopNavigation(contents);
    this.ready = contents.loadURL("about:blank");
    this.ready.catch(() => {});
    if (kind === "hint") return;
    contents.on("before-mouse-event", (event, input) => {
      event.preventDefault();
      const rect = this.bounds;
      if (!rect || owner.isDestroyed()) return;
      const { type, x, y, button, clickCount } = input;
      if (
        type !== "mouseDown" &&
        type !== "mouseUp" &&
        type !== "mouseMove" &&
        type !== "mouseLeave"
      )
        return;
      if (type === "mouseDown") owner.focus();
      owner.sendInputEvent({
        type,
        button,
        clickCount,
        x: rect.x + x,
        y: rect.y + y,
      });
    });
  }

  update(bounds?: Electron.Rectangle) {
    this.bounds = bounds;
    this.pending = !!bounds;
    if (!bounds) {
      if (!this.owner.isDestroyed()) this.parent.removeChildView(this.layer);
    } else if (!this.drawing) {
      void this.draw();
    }
  }

  // A slide can return to the front after capturing a full-resolution frame.
  raise() {
    if (this.bounds && this.style && this.parent.children.at(-1) !== this.layer)
      this.parent.addChildView(this.layer);
  }

  private async draw() {
    this.drawing = true;
    const contents = this.layer.webContents;
    try {
      await this.ready;
      while (this.pending && this.bounds && !this.owner.isDestroyed()) {
        this.pending = false;
        const rect = this.bounds;
        const image = await this.owner.capturePage(rect);
        if (this.bounds !== rect || image.isEmpty() || contents.isDestroyed())
          continue;
        const style = await contents.insertCSS(
          `html { cursor: ${
            this.kind === "hint" ? "default" : "pointer"
          }; background: transparent url("${image.toDataURL()}") center / 100% 100% no-repeat; }`,
        );
        if (contents.isDestroyed()) return;
        if (this.style) await contents.removeInsertedCSS(this.style);
        this.style = style;
        if (this.bounds !== rect || this.owner.isDestroyed()) continue;
        this.layer.setBounds(rect);
        this.layer.setBorderRadius(this.kind === "hint" ? 6 : 12);
        if (!this.parent.children.includes(this.layer))
          this.parent.addChildView(this.layer);
      }
    } catch (error) {
      if (!this.owner.isDestroyed() && !contents.isDestroyed())
        console.warn("Failed to display presentation controls", error);
    } finally {
      this.drawing = false;
    }
  }

  destroy() {
    this.update();
    if (!this.layer.webContents.isDestroyed()) this.layer.webContents.close();
  }
}

// A plain ImageView sits below a macOS WebContentsView. Allocate a separate
// label only on first use. Its bounds never enlarge the control hit area.
export class PresentationDock {
  private readonly controls: DockLayer;
  private hint?: DockLayer;

  constructor(private owner: WebContents, private parent: View) {
    this.controls = new DockLayer(owner, parent, "controls");
  }

  update(bounds?: Electron.Rectangle, hint?: Electron.Rectangle) {
    this.controls.update(bounds);
    if (bounds && hint && !this.hint)
      this.hint = new DockLayer(this.owner, this.parent, "hint");
    this.hint?.update(bounds && hint);
  }

  raise() {
    this.controls.raise();
    this.hint?.raise();
  }

  destroy() {
    this.controls.destroy();
    this.hint?.destroy();
  }
}
