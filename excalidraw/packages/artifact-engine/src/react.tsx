import { useLayoutEffect, useRef } from "react";
import { mount, type Options, type Viewer } from "./viewer";

// Options that do not affect the lease must not trigger an iframe navigation.
export function ArtifactViewer(props: Options) {
  const target = useRef<HTMLSpanElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const callback = useRef(props.onEvent);
  const { host, source, placement, className, viewport, input } = props;
  const width = viewport.mode === "fixed" ? viewport.width : undefined;
  useLayoutEffect(() => {
    callback.current = props.onEvent;
  }, [props.onEvent]);
  useLayoutEffect(() => {
    const instance = mount(target.current!, {
      ...props,
      onEvent: (event, frame) => callback.current(event, frame),
    });
    viewer.current = instance;
    return () => {
      viewer.current = null;
      instance.dispose();
    };
  }, [host, source.id, source.format, placement, className]);
  useLayoutEffect(() => viewer.current?.setTitle(source.title), [source.title]);
  useLayoutEffect(() => viewer.current?.setInputMode(input), [input]);
  useLayoutEffect(() => viewer.current?.setViewport(viewport), [viewport.mode, width]);
  return <span ref={target} style={{ display: "contents" }} />;
}
