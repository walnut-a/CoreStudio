import { useEffect, useRef, useState } from "react";
import type { DesktopBridgeApi } from "../../shared/desktopBridgeTypes";
import type {
  PresentationAccess,
  PresentationPermission,
} from "../../shared/htmlPresentation";
import { copy } from "../copy";
import { sourceIdFromAsset } from "../../shared/linkedDirectories";

export type PresentationControls = Pick<
  DesktopBridgeApi,
  | "htmlPresentationAccess"
  | "onHtmlPresentationEvent"
  | "presentationSource"
  | "presentationCover"
  | "presentationSurface"
>;

export function HtmlPresentationPermissions({
  bridge,
  images,
  projectPath,
  asset,
}: {
  images?: { id: string; name: string }[];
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
    let sequence = 0;
    const refresh = () => {
      const current = ++sequence;
      void bridge.htmlPresentationAccess?.(projectPath, asset).then(
        (value) => {
          if (current === sequence) setAccess(value);
        },
        (err) => {
          if (current === sequence) setError(String(err.message ?? err));
        },
      );
    };
    refresh();
    const unsubscribe = bridge.onHtmlPresentationEvent?.((event) => {
      if (!("asset" in event) || event.asset !== asset) return;
      if (event.type === "changed") refresh();
      if (event.type === "access") {
        sequence++;
        setAccess(event.access);
      }
    });
    return () => {
      sequence++;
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
      <div className="html-presentation__perm-item">
        <label className="html-presentation__perm-toggle">
          <input
            type="checkbox"
            checked={!!access?.local}
            disabled={!access || busy}
            onChange={(event) => {
              if (event.target.checked && !access?.bundled)
                picker.current?.click();
              else void update("local", event.target.checked);
            }}
          />
          <span>{labels.local}</span>
        </label>
        <p>
          {sourceIdFromAsset(asset)
            ? copy.linked.linkPermission
            : labels.localDescription}
        </p>
      </div>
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
      <div className="html-presentation__perm-item">
        <label className="html-presentation__perm-toggle">
          <input
            type="checkbox"
            checked={!!access?.network}
            disabled={!access || busy}
            onChange={(event) => void update("network", event.target.checked)}
          />
          <span>{labels.network}</span>
        </label>
        <p>{labels.networkDescription}</p>
      </div>
      <div className="html-presentation__perm-item">
        <label className="html-presentation__perm-toggle">
          <input
            type="checkbox"
            checked={!!access?.wasm}
            disabled={!access || busy}
            onChange={(event) => void update("wasm", event.target.checked)}
          />
          <span>{labels.wasm}</span>
        </label>
        <p>{labels.wasmDescription}</p>
      </div>
      {images && images.length > 0 && (
        <details className="html-presentation__perm-images">
          <summary>{labels.images}</summary>
          <p>{labels.imagesDescription}</p>
          <div className="html-presentation__perm-image-list">
            {images.map((image) => {
              const pathHint =
                "/project-images/" + encodeURIComponent(image.id);
              return (
                <label
                  key={image.id}
                  className="html-presentation__perm-toggle"
                  title={pathHint}
                >
                  <input
                    type="checkbox"
                    disabled={!access || busy}
                    checked={access?.imageIds?.includes(image.id) ?? false}
                    onChange={async (e) => {
                      if (!bridge.htmlPresentationAccess || !access) return;
                      const ids = new Set(access.imageIds);
                      if (e.target.checked) ids.add(image.id);
                      else ids.delete(image.id);
                      setBusy(true);
                      try {
                        setAccess(
                          await bridge.htmlPresentationAccess(
                            projectPath,
                            asset,
                            {
                              permission: "images",
                              imageIds: [...ids],
                            },
                          ),
                        );
                      } catch (err) {
                        setError(String(err));
                      } finally {
                        setBusy(false);
                      }
                    }}
                  />
                  <span className="html-presentation__perm-image-name">
                    {image.name}
                  </span>
                </label>
              );
            })}
          </div>
        </details>
      )}
      {error && <div role="alert">{error}</div>}
    </section>
  );
}
