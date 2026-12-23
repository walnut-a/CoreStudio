export type Transform = { scale: number; x: number; y: number };
export function fittedSize(width: number, height: number, aspect: number) {
  return { w: Math.min(width, height * aspect), h: Math.min(height, width / aspect) };
}
// Coordinates are fractions of the fitted image, not pixels of the pane.
export class Comparison {
  private view: Transform | null = null;
  private listeners = new Set<() => void>();
  snapshot = () => this.view;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  publish = (view: Transform | null) => {
    this.view = view;
    this.listeners.forEach(listener => listener());
  };
}
