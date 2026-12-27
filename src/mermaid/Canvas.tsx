import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Maximize, Minus, Plus } from 'lucide-react';
import type { Drawing, Tone } from './render';
import type { Target } from './edit';
import { edgeNear, hitTest, locate, type Place } from './geometry';

type View = { x: number; y: number; k: number };
type Point = { x: number; y: number };

const clampZoom = (k: number) => Math.min(8, Math.max(0.05, k));

type Props = {
  drawing: Drawing | null;
  tone: Tone;
  stale: boolean;
  stageRef: RefObject<HTMLDivElement>;
  selected: Target | null;
  /** Whether connections can be drawn from the selected shape. */
  linkable: boolean;
  editing: boolean;
  onSelect: (id: string | null) => void;
  onEditing: (on: boolean) => void;
  onText: (text: string) => void;
  /** A connection drawn from the selected shape: to another one, or to a new one. */
  onLink: (to: string | null) => void;
  onRemove: () => void;
  onUndo: (redo: boolean) => void;
};

/** The diagram: click to select, twice to retype, drag a dot to connect; drag to pan, and pinch,
    ctrl+wheel, buttons or keys to zoom. */
export function Canvas(props: Props) {
  const { drawing, tone, stale, stageRef, selected, linkable, editing, onSelect, onEditing, onText, onLink, onRemove, onUndo } = props;
  const box = useRef<HTMLDivElement>(null);
  const zoomBar = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  const touched = useRef(false); // once moved by hand, typing no longer re-fits
  const pointers = useRef(new Map<number, Point>());
  const press = useRef<{ at: Point; target: Element; moved: boolean } | null>(null);
  const lastTap = useRef<{ id: string; time: number } | null>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [link, setLink] = useState<{ from: Point; to: Point; over: Place | null } | null>(null);
  const width = drawing?.width ?? 0;
  const height = drawing?.height ?? 0;

  const fit = useCallback(() => {
    const el = box.current;
    if (!el || !width || !height) return;
    const pad = Math.min(32, el.clientWidth * 0.06);
    const place = (foot: number) => {
      const room = el.clientHeight - foot;
      const k = clampZoom(Math.min(1.25, (el.clientWidth - pad * 2) / width, (room - pad * 2) / height));
      return { k, x: (el.clientWidth - width * k) / 2, y: (room - height * k) / 2 };
    };
    let next = place(0);
    // If the diagram reaches under the zoom buttons, fit it above them instead.
    const z = zoomBar.current;
    if (z && next.x + width * next.k > z.offsetLeft - 8 && next.y + height * next.k > z.offsetTop - 8) next = place(el.clientHeight - z.offsetTop);
    touched.current = false;
    setView(next);
  }, [width, height]);

  useLayoutEffect(() => {
    if (!touched.current) fit();
  }, [fit]);

  useEffect(() => {
    const ro = new ResizeObserver(() => !touched.current && fit());
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, [fit]);

  const selectedId = selected?.id;
  const shown = selected?.text;
  useLayoutEffect(() => {
    setPlace(selectedId && stageRef.current ? locate(stageRef.current, box.current!, selectedId, shown) : null);
  }, [selectedId, shown, drawing, view, stageRef]);

  // Zoom by `f`, keeping the point under the cursor (default: the middle) in place.
  const zoom = useCallback((f: number, at?: Point) => {
    const el = box.current!;
    const p = at ?? { x: el.clientWidth / 2, y: el.clientHeight / 2 };
    touched.current = true;
    setView((v) => {
      const k = clampZoom(v.k * f);
      return { k, x: p.x - ((p.x - v.x) * k) / v.k, y: p.y - ((p.y - v.y) * k) / v.k };
    });
  }, []);

  const pan = useCallback((dx: number, dy: number) => {
    touched.current = true;
    setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
  }, []);

  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  // React's wheel listener is passive, and the browser's own page zoom has to be stopped.
  useEffect(() => {
    const el = box.current!;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const step = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoom(Math.exp(-Math.max(-60, Math.min(60, step)) * 0.008), local(e));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoom]);

  function onPointerDown(e: React.PointerEvent) {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    press.current = pointers.current.size ? null : { at: local(e), target: e.target as Element, moved: false };
    pointers.current.set(e.pointerId, local(e));
  }
  function onPointerMove(e: React.PointerEvent) {
    const all = pointers.current;
    const prev = all.get(e.pointerId);
    if (!prev) return;
    const now = local(e);
    const p = press.current;
    if (p && !p.moved) {
      if (Math.hypot(now.x - p.at.x, now.y - p.at.y) < 5) return;
      p.moved = true;
    }
    const other = [...all].find(([id]) => id !== e.pointerId)?.[1];
    all.set(e.pointerId, now);
    if (!other) return pan(now.x - prev.x, now.y - prev.y);
    const dist = (p: Point) => Math.hypot(p.x - other.x, p.y - other.y) || 1;
    pan((now.x - prev.x) / 2, (now.y - prev.y) / 2);
    zoom(dist(now) / dist(prev), { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 });
  }
  function onPointerEnd(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
    const p = press.current;
    press.current = null;
    if (!p || p.moved || e.type === 'pointercancel' || !stageRef.current) return;
    const id = hitTest(stageRef.current, p.target) ?? edgeNear(stageRef.current, e.clientX, e.clientY);
    const last = lastTap.current;
    const again = id !== null && last?.id === id && e.timeStamp - last.time < 400;
    lastTap.current = id ? { id, time: e.timeStamp } : null;
    if (again) onEditing(true);
    else onSelect(id);
  }

  // ── drawing a connection from one of the dots ──
  function onDotDown(e: React.PointerEvent) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const from = local(e);
    setLink({ from, to: from, over: null });
  }
  function targetAt(e: React.PointerEvent) {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const stage = stageRef.current;
    if (!el || !stage?.contains(el)) return null;
    const id = hitTest(stage, el);
    return id && id !== selectedId && /^[nps]:/.test(id) ? id : null;
  }
  function onDotMove(e: React.PointerEvent) {
    if (!link) return;
    const id = targetAt(e);
    setLink({ ...link, to: local(e), over: id ? locate(stageRef.current!, box.current!, id) : null });
  }
  function onDotUp(e: React.PointerEvent) {
    if (!link) return;
    setLink(null);
    if (e.type === 'pointercancel') return;
    const to = targetAt(e);
    const p = local(e);
    const r = place?.box;
    // Let go over the shape itself after a real drag: a change of mind.
    const home = r && p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h;
    const dragged = Math.hypot(p.x - link.from.x, p.y - link.from.y) > 8;
    if (to || !dragged || !home) onLink(to);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      return onUndo(e.shiftKey);
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const act: Record<string, () => void> = {
      ArrowLeft: () => pan(40, 0), ArrowRight: () => pan(-40, 0),
      ArrowUp: () => pan(0, 40), ArrowDown: () => pan(0, -40),
      '+': () => zoom(1.25), '=': () => zoom(1.25), '-': () => zoom(0.8), '0': fit,
      ...(selected && {
        Enter: () => onEditing(true), F2: () => onEditing(true), Escape: () => onSelect(null),
        Delete: onRemove, Backspace: onRemove,
      }),
    };
    if (!Object.hasOwn(act, e.key)) return;
    e.preventDefault();
    act[e.key]();
  }

  return (
    <div className={`mm-canvas ${tone}`}>
      <div
        ref={box}
        className="mm-viewport"
        tabIndex={0}
        role="group"
        aria-label="Diagram. Arrow keys pan, plus and minus zoom, 0 fits. With something selected, Enter edits its text and Delete removes it."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onKeyDown={onKeyDown}
        onClick={(e) => (e.target as Element).closest('a') && !e.metaKey && !e.ctrlKey && e.preventDefault()}
      >
        {drawing && (
          <div
            ref={stageRef}
            className={`mm-stage${stale ? ' stale' : ''}`}
            style={{ width: width * view.k, height: height * view.k, transform: `translate(${view.x}px, ${view.y}px)` }}
            dangerouslySetInnerHTML={{ __html: drawing.svg }}
          />
        )}
      </div>
      {place && !stale && (
        <div className="mm-overlay">
          <svg aria-hidden>
            {place.gap && (
              <mask id="mm-gap" maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
                <rect width="100%" height="100%" fill="#fff" />
                <rect x={place.gap.x} y={place.gap.y} width={place.gap.w} height={place.gap.h} fill="#000" />
              </mask>
            )}
            <g mask={place.gap && 'url(#mm-gap)'}>
              {place.paths.map((p, i) => (
                <path key={i} className="mm-sel-path" d={p.d} transform={p.transform} />
              ))}
            </g>
            {link && <line x1={link.from.x} y1={link.from.y} x2={link.to.x} y2={link.to.y} />}
          </svg>
          {!place.paths.length && <Outline box={place.box} />}
          {link?.over && <Outline box={link.over.box} />}
          {linkable && !editing && DOTS.map(([x, y]) => (
            <span
              key={`${x}${y}`}
              className="mm-dot"
              title="Drag to connect, click to add"
              style={{ left: place.box.x - 5 + (place.box.w + 10) * x, top: place.box.y - 5 + (place.box.h + 10) * y }}
              onPointerDown={onDotDown}
              onPointerMove={onDotMove}
              onPointerUp={onDotUp}
              onPointerCancel={onDotUp}
            />
          ))}
          {editing && selected && selected.text !== null && (
            <TextBox
              key={selected.id}
              place={place}
              text={selected.text}
              onDone={(text) => {
                onEditing(false);
                if (text !== null) onText(text);
              }}
              onClose={() => box.current?.focus()}
            />
          )}
        </div>
      )}
      <div className="mm-zoom" ref={zoomBar}>
        <button type="button" onClick={() => zoom(0.8)} aria-label="Zoom out"><Minus size={14} strokeWidth={1.5} /></button>
        <span>{Math.round(view.k * 100)}%</span>
        <button type="button" onClick={() => zoom(1.25)} aria-label="Zoom in"><Plus size={14} strokeWidth={1.5} /></button>
        <button type="button" onClick={fit} aria-label="Fit diagram" title="Fit"><Maximize size={13} strokeWidth={1.5} /></button>
      </div>
    </div>
  );
}

const DOTS = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]] as const;

function Outline({ box: b }: { box: Place['box'] }) {
  return <span className="mm-outline" style={{ left: b.x - 5, top: b.y - 5, width: b.w + 10, height: b.h + 10 }} />;
}

/** Retype a label where it stands. Enter or leaving keeps the text, Escape drops it. */
function TextBox({ place, text, onDone, onClose }: { place: Place; text: string; onDone: (text: string | null) => void; onClose: () => void }) {
  const [value, setValue] = useState(text);
  const done = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.select(), []);
  function finish(next: string | null) {
    if (done.current) return;
    done.current = true;
    onDone(next);
  }
  return (
    <input
      ref={input}
      autoFocus
      className="mm-input"
      aria-label="Text"
      value={value}
      style={{ left: place.label.x, top: place.label.y, width: `max(${Math.round(place.label.w)}px, ${Math.min(48, Math.max(16, value.length + 4))}ch)` }}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(value)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
        finish(e.key === 'Enter' ? value : null);
        onClose();
      }}
    />
  );
}
