import { PAPER, type Tone } from './render';

// Mermaid colours its SVG with CSS variables and relative colours. Browsers cope,
// but Inkscape, Figma and friends don't, so exports carry the computed values.
const INHERITED = [
  'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'fill-opacity',
  'stroke-opacity', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'visibility',
];
const OWN: Record<string, string> = {
  opacity: '1', 'stop-color': 'rgb(0, 0, 0)', 'stop-opacity': '1', 'dominant-baseline': 'auto', 'text-decoration-line': 'none',
};

const px = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
const colors = new Map<string, string>();

function plainColor(v: string) {
  if (!v.includes('(') || v.startsWith('rgb') || v.startsWith('url')) return v;
  let out = colors.get(v);
  if (!out) {
    px.clearRect(0, 0, 1, 1);
    px.fillStyle = v;
    px.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = px.getImageData(0, 0, 1, 1).data;
    out = a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${+(a / 255).toFixed(3)})`;
    colors.set(v, out);
  }
  return out;
}

function flatten(live: Element, copy: Element, root: boolean) {
  const cs = getComputedStyle(live);
  const parent = root ? null : getComputedStyle(live.parentElement!);
  const css: string[] = [];
  for (const p of INHERITED) {
    const v = cs.getPropertyValue(p);
    if (!parent || v !== parent.getPropertyValue(p)) css.push(`${p}:${plainColor(v)}`);
    copy.removeAttribute(p);
  }
  for (const [p, initial] of Object.entries(OWN)) {
    const v = cs.getPropertyValue(p);
    if (v && v !== initial) css.push(`${p}:${plainColor(v)}`);
  }
  if (cs.display === 'none') css.push('display:none');
  copy.removeAttribute('style');
  if (css.length) copy.setAttribute('style', css.join(';'));
  // The trees still match one to one: nothing has been removed from the copy yet.
  for (let i = 0; i < live.children.length; i++) flatten(live.children[i], copy.children[i], false);
}

let font: Promise<string> | undefined;
function interFace() {
  return (font ??= fetch('/fonts/inter-latin.woff2')
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`font: ${r.status}`))))
    .then(
      (b) =>
        new Promise<string>((resolve, reject) => {
          const fr = new FileReader();
          fr.onload = () => resolve(`@font-face{font-family:Inter;font-weight:100 900;src:url(${fr.result}) format('woff2')}`);
          fr.onerror = () => reject(fr.error);
          fr.readAsDataURL(b);
        }),
    )
    .catch(() => {
      font = undefined; // try again next time; the fallback font still reads fine
      return '';
    }));
}

/** A self-contained SVG file: plain colours, real size, font included. */
export async function svgFile(live: SVGSVGElement, width: number, height: number) {
  const copy = live.cloneNode(true) as SVGSVGElement;
  flatten(live, copy, true);
  copy.querySelectorAll('style').forEach((s) => s.remove());
  copy.setAttribute('width', String(width));
  copy.setAttribute('height', String(height));
  const face = await interFace();
  if (face) {
    const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
    style.textContent = face;
    copy.prepend(style);
  }
  return new XMLSerializer().serializeToString(copy);
}

export async function pngFile(live: SVGSVGElement, width: number, height: number, tone: Tone) {
  const svg = await svgFile(live, width, height);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const pad = 24;
    // 2x for sharp text, less when that would pass the size browsers allow.
    const scale = Math.min(2, 8000 / (Math.max(width, height) + pad * 2));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round((width + pad * 2) * scale);
    canvas.height = Math.round((height + pad * 2) * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = PAPER[tone];
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, pad * scale, pad * scale, width * scale, height * scale);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not create the PNG'))), 'image/png'),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
