export type Edge = "left" | "right" | "top" | "bottom";
export type Placement = { target: string; edge: Edge };
type Axis = "x" | "y";
type Size = { weight: number; alternateWeight: number };
export type Node = Size & ({ id: string } | { axis: Axis; children: Node[] });
export type Layout = Extract<Node, { axis: Axis }>;
export type Rect = { left: number; top: number; width: number; height: number };
export type Divider = Rect & {
  axis: Axis; a: string; b: string; start: number; total: number; min: number; max: number;
  lengths: Record<string, number>;
};

export function leaf(id: string, weight = 1, alternateWeight = weight): Node {
  return { id, weight, alternateWeight };
}
export function initialLayout(): Layout {
  return { axis: "x", weight: 1, alternateWeight: 1, children: [leaf("canvas"), leaf("materials", .28, .85)] };
}
export function ids(node: Node): string[] {
  return "id" in node ? [node.id] : node.children.flatMap(ids);
}
const sized = (node: Node, size: Size): Node => ({ ...node, weight: size.weight, alternateWeight: size.alternateWeight });

// Never move DOM nodes. Only the geometry tree changes when a pane is docked.
export function remove(root: Layout, id: string): Layout {
  const children: Node[] = [];
  for (const node of root.children) {
    if ("id" in node) {
      if (node.id !== id) children.push(node);
    } else {
      const group = remove(node, id);
      if (group.children.length === 1) children.push(sized(group.children[0]!, group));
      else if (group.children.length) children.push(group);
    }
  }
  return { ...root, children };
}

export function append(root: Layout, id: string): Layout {
  const children = [...root.children];
  const last = children.at(-1);
  const beforeMaterials = last && "id" in last && last.id === "materials";
  children.splice(children.length - (beforeMaterials ? 1 : 0), 0, leaf(id));
  return { ...root, children };
}

export function dock(root: Layout, id: string, {target, edge}: Placement): Layout {
  if (target === id || !ids(root).includes(target)) return root;
  const axis = edge === "left" || edge === "right" ? "x" : "y";
  const before = edge === "left" || edge === "top";
  let moving = leaf(id);
  function find(group: Layout) {
    for (const node of group.children) {
      if (!("id" in node)) find(node);
      else if (node.id === id && group.axis === axis) moving = node;
    }
  }
  find(root);
  function insert(group: Layout): Layout {
    return { ...group, children: group.children.flatMap((node): Node[] => {
      if (!("id" in node)) return [insert(node)];
      if (node.id !== target) return [node];
      const sameAxis = group.axis === axis;
      const pair = sameAxis ? [moving, node] : [leaf(id), leaf(target)];
      if (!before) pair.reverse();
      if (sameAxis) return pair;
      return [{ axis, weight: node.weight, alternateWeight: node.alternateWeight, children: pair }];
    }) };
  }
  return insert(remove(root, id));
}

export function toggleSizes(group: Layout): Layout {
  return { ...group, children: group.children.map(node => ({
    ...("id" in node ? node : toggleSizes(node)), weight: node.alternateWeight, alternateWeight: node.weight,
  })) };
}

export function resize(group: Layout, a: string, b: string, share: number, lengths?: Record<string, number>): Layout {
  const first = group.children.find(node => ids(node).includes(a));
  const second = group.children.find(node => ids(node).includes(b));
  if (!first || !second || !(share > 0 && share < 1)) return group;
  if (first === second) {
    return { ...group, children: group.children.map(node => node === first && !("id" in node)
      ? resize(node, a, b, share, lengths) : node) };
  }
  // Minimum widths can override weights. Start from the rendered lengths so
  // dragging a constrained divider doesn't make unrelated siblings jump.
  const visible = new Map<Node, number>();
  let pixels = 0, weights = 0;
  if (lengths) for (const child of group.children) {
    const key = ids(child).find(id => lengths[id] != null);
    if (!key) continue;
    visible.set(child, lengths[key]!);
    pixels += lengths[key]!;
    weights += child.weight;
  }
  const browser = ids(first).includes("materials") || ids(second).includes("materials");
  const combined = pixels ? (visible.get(first)! + visible.get(second)!) * weights / pixels : first.weight + second.weight;
  return { ...group, children: group.children.map(node => {
    if (node !== first && node !== second) {
      return visible.has(node) ? { ...node, weight: visible.get(node)! * weights / pixels } : node;
    }
    const ratio = node === first ? share : 1 - share;
    return { ...node, weight: combined * ratio,
      alternateWeight: browser ? node.alternateWeight : (first.alternateWeight + second.alternateWeight) * ratio };
  }) };
}

// Freeze undersized children at their minimum, then distribute the remaining
// length proportionally. Rounding shared boundaries avoids hairline gaps.
function distribute(length: number, children: Node[], minima: number[]) {
  const sizes = new Array<number>(children.length);
  let pending = children.map((_, i) => i);
  while (pending.length) {
    const scale = length / pending.reduce((sum, i) => sum + children[i]!.weight, 0);
    const rest: number[] = [];
    for (const i of pending) {
      const wanted = children[i]!.weight * scale;
      sizes[i] = Math.max(minima[i]!, wanted);
      if (wanted < minima[i]!) length -= minima[i]!;
      else rest.push(i);
    }
    if (rest.length === pending.length) break;
    pending = rest;
  }
  return sizes;
}

// Allocate the outer inset once, and a gutter only between visible siblings.
const paneGap = 6;
const frameInset = 8;
const dividerHitSize = 10;

export function geometry(root: Layout, visible: Set<string>, width: number, height: number) {
  // Keep the desk visible around the canvas, including solo mode. Standalone viewers stay edge-to-edge.
  const inset = visible.size > 1 || visible.has("canvas") ? frameInset : 0;
  const innerWidth = Math.max(0, width - inset * 2);
  const innerHeight = Math.max(0, height - inset * 2);
  const boxes = new Map<string, Rect>();
  const dividers: Divider[] = [];
  const limits = new Map<Node, { width: number; height: number; first: string }>();
  function measure(node: Node): void {
    if ("id" in node) {
      if (visible.has(node.id)) limits.set(node, { first: node.id, width: visible.size === 1 ? 0 :
        innerWidth < 608 + paneGap ? innerWidth : node.id === "canvas" ? 320 : 288, height: visible.size === 1 ? 0 : 180 });
      return;
    }
    let w = 0, h = 0, first = "";
    for (const child of node.children) {
      measure(child);
      const limit = limits.get(child);
      if (!limit) continue;
      const gap = first ? paneGap : 0;
      first ||= limit.first;
      w = node.axis === "x" ? w + gap + limit.width : Math.max(w, limit.width);
      h = node.axis === "y" ? h + gap + limit.height : Math.max(h, limit.height);
    }
    if (first) limits.set(node, { width: w, height: h, first });
  }
  function place(node: Node, rect: Rect) {
    if ("id" in node) { boxes.set(node.id, rect); return; }
    const x = node.axis === "x";
    const dimension = x ? "width" : "height";
    const children = node.children.filter(child => limits.has(child));
    const minima = children.map(child => limits.get(child)![dimension]);
    const sizes = distribute(rect[dimension] - paneGap * (children.length - 1), children, minima);
    const lengths = Object.fromEntries(children.map((child, i) => [limits.get(child)!.first, sizes[i]!]));
    let cursor = 0;
    children.forEach((child, i) => {
      const offset = Math.round(cursor);
      cursor += sizes[i]!;
      const end = Math.round(cursor);
      place(child, { ...rect, [x ? "left" : "top"]: rect[x ? "left" : "top"] + offset, [dimension]: end - offset });
      const next = children[i + 1];
      if (!next) return;
      const total = Math.round(cursor + sizes[i + 1]!) - offset;
      dividers.push({ ...rect, lengths, axis: node.axis, a: limits.get(child)!.first, b: limits.get(next)!.first,
        [x ? "left" : "top"]: rect[x ? "left" : "top"] + end + (paneGap - dividerHitSize) / 2,
        [dimension]: dividerHitSize,
        start: end - offset, total, min: minima[i]!, max: total - minima[i + 1]! });
      cursor += paneGap;
    });
  }
  measure(root);
  const min = limits.get(root);
  const minHeight = (min?.height ?? 0) + inset * 2;
  const minWidth = (min?.width ?? 0) + inset * 2;
  if (min) place(root, { left: inset, top: inset, width: Math.max(innerWidth, min.width), height: Math.max(innerHeight, min.height) });
  return { boxes, dividers, minHeight, minWidth, overflows: minWidth > width || minHeight > height };
}

export function dropEdge(box: Rect, x: number, y: number, edgesOnly = false): Edge | undefined {
  const dx = (x - box.left) / box.width, dy = (y - box.top) / box.height;
  const horizontal = Math.min(dx, 1 - dx), vertical = Math.min(dy, 1 - dy);
  const distance = Math.min(horizontal, vertical);
  if (distance < 0 || distance > (edgesOnly ? .17 : .35)) return;
  return vertical < horizontal ? (dy < .5 ? "top" : "bottom") : (dx < .5 ? "left" : "right");
}
