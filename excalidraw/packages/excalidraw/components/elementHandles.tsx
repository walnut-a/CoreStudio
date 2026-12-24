import React from "react";

import { POINTER_BUTTON } from "@excalidraw/common";

import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";

import type App from "./App";

type HandleDown = (
  event: React.PointerEvent<HTMLElement>,
  target: NonDeletedExcalidrawElement,
) => void;

/** A host can draw a label, but only the editor can start a selection gesture. */
export function renderEmbeddableHandle(
  app: App,
  element: NonDeletedExcalidrawElement,
  visible: boolean,
  left: number,
  top: number,
  onDown: HandleDown,
) {
  const selected = !!app.state.selectedElementIds[element.id];
  if (element.type !== "embeddable" || (!visible && !selected)) {
    return null;
  }
  const interaction = app.props.UIOptions.getEmbeddableInteraction?.(element);
  const label = interaction?.renderLabel?.({
    left,
    top,
    width: element.width * app.state.zoom.value,
    viewportWidth: app.state.width,
    selected,
  });
  if (!label) {
    return null;
  }
  return (
    <div
      key={element.id}
      className="excalidraw__embeddable-label"
      hidden={!visible}
      onPointerDown={(event) => {
        if (
          event.button !== POINTER_BUTTON.MAIN ||
          element.locked ||
          !app.isInteractionEnabled() ||
          app.state.viewModeEnabled ||
          app.state.activeTool.type !== "selection"
        ) {
          return;
        }
        event.preventDefault();
        app.focusContainer();
        onDown(event, element);
      }}
    >
      {label}
    </div>
  );
}

/** Filter before the editor's animation-frame throttle. A second pointer must
 * neither replace a pending move nor finish the original gesture. */
export function listenToElementHandle(
  app: App,
  down: React.PointerEvent<HTMLElement>,
  move: (event: PointerEvent) => void,
  finish: (event: PointerEvent) => void,
) {
  const win = app.ownerWindow;
  const controller = new win.AbortController();
  const options = { signal: controller.signal };
  const owned = (handler: typeof move) => (event: PointerEvent) => {
    if (event.pointerId === down.pointerId) {
      handler(event);
    }
  };
  const interrupt = () => finish(down.nativeEvent);
  win.addEventListener("pointermove", owned(move), options);
  win.addEventListener("pointerup", owned(finish), options);
  down.currentTarget.addEventListener("pointercancel", owned(finish), options);
  down.currentTarget.addEventListener(
    "lostpointercapture",
    owned(finish),
    options,
  );
  win.addEventListener("blur", interrupt, options);
  const unsubscribe = app.onEvent("editor:unmount", interrupt);
  // Covers a normal release and the editor's missing-pointer-up recovery.
  app.onPointerUpEmitter.once(() => {
    controller.abort();
    unsubscribe();
  });
}
