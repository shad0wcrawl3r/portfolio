// Finds diagram parts on screen. Mermaid marks each one with data-ast, the id of its
// syntax tree node; labels drawn apart from their part only share its data-id.

type Box = { x: number; y: number; w: number; h: number };
export type Place = {
  box: Box;
  /** Centre and width of the words, for the text box. */
  label: { x: number; y: number; w: number };
  /** A connection's label, which its traced line should not cross. */
  gap?: Box;
  /** For a connection: its line, to trace instead of boxing it. */
  paths: { d: string; transform: string }[];
};

const isLine = (id: string) => id.startsWith('e:');
const parts = (stage: Element, id: string) => [...stage.querySelectorAll<SVGGraphicsElement>(`[data-ast="${CSS.escape(id)}"]`)];
const lines = (el: Element) =>
  [...(el.matches('path') ? [el] : el.querySelectorAll('path:not(.marker)'))].filter((p): p is SVGPathElement => p instanceof SVGPathElement);

export function hitTest(stage: Element, target: Element): string | null {
  const el = target.closest('[data-ast], [data-id]');
  if (!el || !stage.contains(el)) return null;
  const own = el.getAttribute('data-ast');
  if (own) return own;
  const twin = stage.querySelector(`[data-ast][data-id="${CSS.escape(el.getAttribute('data-id')!)}"]`);
  return twin?.getAttribute('data-ast') ?? null;
}

/** Lines are too thin to click, so take the closest one within a few pixels. */
export function edgeNear(stage: Element, x: number, y: number): string | null {
  let best = 10;
  let id: string | null = null;
  for (const el of stage.querySelectorAll('[data-ast^="e:"]')) {
    const r = el.getBoundingClientRect();
    if (x < r.left - best || x > r.right + best || y < r.top - best || y > r.bottom + best) continue;
    for (const path of lines(el)) {
      const m = path.getScreenCTM();
      if (!m) continue;
      const total = path.getTotalLength();
      const step = Math.max(total / 400, 4 / Math.max(Math.abs(m.a), 0.05));
      for (let at = 0; at <= total; at += step) {
        const p = path.getPointAtLength(at).matrixTransform(m);
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < best) {
          best = d;
          id = el.getAttribute('data-ast');
        }
      }
    }
  }
  return id;
}

function union(els: Element[], origin: DOMRect): Box | null {
  const rs = els.map((e) => e.getBoundingClientRect()).filter((r) => r.width || r.height);
  if (!rs.length) return null;
  const x = Math.min(...rs.map((r) => r.left));
  const y = Math.min(...rs.map((r) => r.top));
  return {
    x: x - origin.left,
    y: y - origin.top,
    w: Math.max(...rs.map((r) => r.right)) - x,
    h: Math.max(...rs.map((r) => r.bottom)) - y,
  };
}

/** Where a part is, in pixels from the corner of `frame`. `shown` picks out its
    label when it has several texts. */
export function locate(stage: Element, frame: Element, id: string, shown?: string | null): Place | null {
  const els = parts(stage, id);
  const origin = frame.getBoundingClientRect();
  const box = union(els, origin);
  if (!box) return null;
  const dataId = els[0].getAttribute('data-id');
  const twins = dataId ? [...stage.querySelectorAll(`[data-id="${CSS.escape(dataId)}"]:not([data-ast])`)] : [];
  if (isLine(id)) {
    const paths = els.flatMap(lines);
    const words = union(twins, origin);
    const mid = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
    const m = paths[0]?.getScreenCTM();
    if (m) {
      const p = paths[0].getPointAtLength(paths[0].getTotalLength() / 2).matrixTransform(m);
      mid.x = p.x - origin.left;
      mid.y = p.y - origin.top;
    }
    return {
      box,
      gap: words ?? undefined,
      label: words ? { x: words.x + words.w / 2, y: words.y + words.h / 2, w: words.w } : { ...mid, w: 0 },
      paths: paths.flatMap((p) => {
        const c = p.getScreenCTM();
        return c ? [{ d: p.getAttribute('d') ?? '', transform: `matrix(${c.a} ${c.b} ${c.c} ${c.d} ${c.e - origin.left} ${c.f - origin.top})` }] : [];
      }),
    };
  }
  const texts = els.flatMap((e) => (e.matches('text') ? [e] : [...e.querySelectorAll('text')]));
  const text = texts.find((t) => t.textContent?.trim() === shown) ?? texts[0];
  const words = text ? union([text], origin) : null;
  const at = words ?? box;
  return { box, label: { x: at.x + at.w / 2, y: at.y + at.h / 2, w: Math.min(at.w + 24, 320) }, paths: [] };
}
