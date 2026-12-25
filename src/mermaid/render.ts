import mermaid, { MermaidError, type InitializeConfig } from 'mermaid';
import { toDoc, type Doc } from './edit';

export type Tone = 'dark' | 'light';
export type Drawing = { type: string; svg: string; width: number; height: number; doc: Doc };
export type Problem = { message: string; line?: number; column?: number; from?: number; to?: number };

export const PAPER: Record<Tone, string> = { dark: '#15191e', light: '#ffffff' };

// Toned hues for the diagrams that need categories (pie, git, mindmap).
const HUES: Record<Tone, string[]> = {
  dark: ['#3d8f63', '#4d7fa8', '#a07c37', '#8a6aa3', '#a85d58', '#3f8c8c', '#7b8450', '#66758f'],
  light: ['#a9dfc0', '#b5d3ea', '#efd9a5', '#d9c5e8', '#efc0bc', '#aedcdc', '#d3dbab', '#c5cedd'],
};

function theme(tone: Tone): InitializeConfig {
  const dark = tone === 'dark';
  const text = dark ? '#e8ebef' : '#15191e';
  const line = dark ? '#8a929e' : '#5b6470';
  const vars: Record<string, string | boolean> = {
    darkMode: dark,
    background: PAPER[tone],
    primaryColor: dark ? '#1e2329' : '#f3f5f7',
    primaryTextColor: text,
    primaryBorderColor: dark ? '#59616c' : '#9aa3ae',
    secondaryColor: dark ? '#252b32' : '#e8ebef',
    tertiaryColor: dark ? '#191e23' : '#f9fafb',
    lineColor: line,
    textColor: text,
    titleColor: text,
    rowOdd: dark ? '#1e2329' : '#ffffff',
    rowEven: dark ? '#191e23' : '#f3f5f7',
  };
  HUES[tone].forEach((c, i) => {
    vars[`cScale${i}`] = c;
    vars[`cScaleLabel${i}`] = text;
    vars[`pie${i + 1}`] = c;
    vars[`git${i}`] = c;
    vars[`gitBranchLabel${i}`] = text;
  });
  return { theme: 'base', themeVariables: vars };
}

// "strict" because the source can come from someone else's share link.
mermaid.initialize({
  startOnLoad: false,
  securityLevel: 'strict',
  fontFamily: "Inter, 'Segoe UI', system-ui, sans-serif",
});

export async function draw(code: string, tone: Tone): Promise<Drawing> {
  // Labels are measured with the page's font, so it has to be there first.
  await document.fonts.load('16px Inter').catch(() => {});
  const config = theme(tone);
  const r = await mermaid.render('diagram', code, { config });
  const p = await mermaid.prepare(code, { config }); // cached by the render above
  return { type: p.diagramType, svg: r.svg, width: r.width, height: r.height, doc: toDoc(code, p.diagramType, p.parse) };
}

/** Whether `code` still parses, and into as many statements as wanted if that is given. */
export async function isValid(code: string, statements?: number) {
  try {
    const p = await mermaid.prepare(code);
    return statements === undefined || p.parse.statements.length === statements;
  } catch {
    return false;
  }
}

/** The diagram in box-drawing characters, or null for types that have no text form. */
export async function drawText(code: string): Promise<string | null> {
  if (!mermaid.supportsFormat(mermaid.detectType(code), 'ascii')) return null;
  return (await mermaid.render('text', code, { format: 'ascii' })).text;
}

export function toProblem(e: unknown): Problem {
  if (!(e instanceof MermaidError)) return { message: e instanceof Error ? e.message : String(e) };
  if (e.code === 'UNSUPPORTED_DIAGRAM') {
    return { message: 'Start with a diagram type, such as flowchart LR or sequenceDiagram.', line: 1 };
  }
  const at = e.offset !== undefined && e.line !== undefined;
  return {
    message: e.shortMessage ?? e.message,
    line: e.line,
    column: e.column,
    from: at ? e.offset : undefined,
    to: at ? e.offset! + Math.max(1, e.length ?? 1) : undefined,
  };
}
