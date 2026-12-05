import { useEffect, useRef, useState } from "react";
import type { DesktopBridgeApi } from "../../shared/desktopBridgeTypes";
import type {
  PresentationAccess,
  PresentationPermission,
} from "../../shared/htmlPresentation";
import { copy } from "../copy";

export type PresentationControls = Pick<
  DesktopBridgeApi,
  "htmlPresentationAccess" | "onHtmlPresentationEvent"
>;

export function HtmlPresentationPermissions({
  bridge,
  projectPath,
  asset,
}: {
  bridge: PresentationControls;
  projectPath: string;
  asset: string;
}) {
  const [access, setAccess] = useState<PresentationAccess>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const labels = copy.htmlPresentation;
  useEffect(() => {
    let current = true;
    const unsubscribe = bridge.onHtmlPresentationEvent?.((event) => {
      if (event.type === "access" && event.asset === asset) {
        current = false;
        setAccess(event.access);
      }
    });
    bridge.htmlPresentationAccess?.(projectPath, asset).then(
      (value) => {
        if (current) setAccess(value);
      },
      (err) => {
        if (current) setError(String(err.message ?? err));
      },
    );
    return () => {
      current = false;
      unsubscribe?.();
    };
  }, [bridge, projectPath, asset]);
  const update = async (
    permission: PresentationPermission,
    enabled: boolean,
    file?: File,
  ) => {
    if (!bridge.htmlPresentationAccess) return;
    setBusy(true);
    setError("");
    try {
      setAccess(
        await bridge.htmlPresentationAccess(
          projectPath,
          asset,
          { permission, enabled },
          file,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section
      className="html-presentation__permissions"
      aria-label={labels.permissions}
    >
      <label>
        <input
          type="checkbox"
          checked={!!access?.local}
          disabled={!access || busy}
          onChange={(event) => {
            if (event.target.checked && !access?.bundled)
              picker.current?.click();
            else void update("local", event.target.checked);
          }}
        />{" "}
        {labels.local}
      </label>
      <p>{labels.localDescription}</p>
      <input
        type="file"
        hidden
        ref={(el) => {
          picker.current = el;
          el?.setAttribute("webkitdirectory", "");
        }}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void update("local", true, file);
        }}
      />
      <label>
        <input
          type="checkbox"
          checked={!!access?.network}
          disabled={!access || busy}
          onChange={(event) => void update("network", event.target.checked)}
        />{" "}
        {labels.network}
      </label>
      <p>{labels.networkDescription}</p>
      <label>
        <input
          type="checkbox"
          checked={!!access?.wasm}
          disabled={!access || busy}
          onChange={(event) => void update("wasm", event.target.checked)}
        />{" "}
        {labels.wasm}
      </label>
      <p>{labels.wasmDescription}</p>
      {error && <div role="alert">{error}</div>}
    </section>
  );
}
