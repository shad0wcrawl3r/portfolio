import { useEffect, useRef, type MutableRefObject } from 'react';
import { EditorState, StateEffect, StateField, type Extension } from '@codemirror/state';
import {
  Decoration, EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers,
  type DecorationSet,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab, isolateHistory } from '@codemirror/commands';
import { HighlightStyle, StreamLanguage, bracketMatching, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import type { Problem } from './render';

const DIAGRAMS =
  /^(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(-v2)?|erDiagram|gantt|pie|gitGraph|mindmap|timeline|journey|quadrantChart|requirementDiagram|C4\w+|sankey|xychart|block|packet|kanban|architecture|radar|treemap)(-beta)?\b/;
const KEYWORDS =
  /^(subgraph|end|direction|participant|actor|activate|deactivate|loop|alt|else|opt|par|and|critical|break|rect|note|Note|over|class|classDef|style|linkStyle|click|state|section|title|dateFormat|axisFormat|commit|branch|checkout|merge|cherry-pick|tag|as|showData|autonumber|namespace|LR|RL|TB|TD|BT)\b/;

const mermaidLanguage = StreamLanguage.define({
  name: 'mermaid',
  token(s) {
    if (s.eatSpace()) return null;
    if (s.match(/^%%.*/)) return 'comment';
    if (s.match(/^"[^"]*"?/)) return 'string';
    if (s.match(DIAGRAMS)) return 'typeName';
    if (s.match(KEYWORDS)) return 'keyword';
    if (s.match(/^[<|}o*x]*(--|==|-\.|\.\.|->)[-=.>|{ox*)+]*/)) return 'operator';
    if (s.match(/^\d[\d.]*/)) return 'number';
    if (s.match(/^[\p{L}_][\p{L}\p{N}_]*/u)) return null;
    s.next();
    return null;
  },
  languageData: { commentTokens: { line: '%%' } },
});

const highlight = HighlightStyle.define([
  { tag: t.typeName, color: 'var(--accent)' },
  { tag: t.keyword, color: 'var(--mm-key)' },
  { tag: t.string, color: 'var(--mm-str)' },
  { tag: t.number, color: 'var(--mm-str)' },
  { tag: t.operator, color: 'var(--fg-2)' },
  { tag: t.comment, color: 'var(--fg-2)', fontStyle: 'italic' },
]);

const setProblem = StateEffect.define<Problem[]>();
const problemField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, tr) {
    marks = marks.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setProblem)) continue;
      const { doc } = tr.state;
      marks = Decoration.set(
        e.value.flatMap((p) => {
          if (!p.line) return [];
          const line = doc.line(Math.min(p.line, doc.lines));
          const ranges = [Decoration.line({ class: 'mm-bad-line' }).range(line.from)];
          const to = Math.min(p.to ?? 0, line.to);
          if (p.from !== undefined && p.from >= line.from && p.from < to) {
            ranges.push(Decoration.mark({ class: 'mm-bad' }).range(p.from, to));
          }
          return ranges;
        }),
        true,
      );
    }
    return marks;
  },
  provide: (f) => EditorView.decorations.from(f),
});

type Props = {
  initial: string;
  problem: Problem | Problem[] | null;
  onChange: (code: string, pasted: boolean) => void;
  viewRef: MutableRefObject<EditorView | null>;
  language?: Extension;
  label?: string;
  onCursor?: (offset: number, typed: boolean) => void;
};

export function Editor({ initial, problem, onChange, viewRef, language = mermaidLanguage, label = 'Mermaid source', onCursor }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const change = useRef(onChange);
  change.current = onChange;
  const cursor = useRef(onCursor);
  cursor.current = onCursor;
  const first = useRef(initial);

  useEffect(() => {
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: first.current,
        extensions: [
          lineNumbers(), highlightActiveLine(), highlightActiveLineGutter(), drawSelection(), history(),
          bracketMatching(), indentUnit.of('  '), EditorView.lineWrapping,
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          language, syntaxHighlighting(highlight), problemField,
          EditorView.theme({}, { dark: true }),
          EditorView.contentAttributes.of({
            'aria-label': `${label}. Press Escape, then Tab, to leave the editor.`,
          }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) change.current(u.state.doc.toString(), u.transactions.some((t) => t.isUserEvent('input.paste') || t.isUserEvent('input.drop')));
            if (u.docChanged || u.selectionSet) cursor.current?.(u.state.selection.main.from, u.docChanged);
          }),
        ],
      }),
    });
    viewRef.current = view;
    return () => {
      first.current = view.state.doc.toString();
      view.destroy();
      viewRef.current = null;
    };
  }, [viewRef, language, label]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: setProblem.of(problem ? [problem].flat() : []) });
  }, [problem, viewRef]);

  return <div className="mm-editor" ref={host} />;
}

/** Put in new text by touching only the part that differs, as one undo step. */
export function patch(view: EditorView, code: string) {
  const old = view.state.doc.toString();
  let from = 0;
  while (from < old.length && old[from] === code[from]) from++;
  let a = old.length;
  let b = code.length;
  while (a > from && b > from && old[a - 1] === code[b - 1]) a--, b--;
  view.dispatch({ changes: { from, to: a, insert: code.slice(from, b) }, annotations: isolateHistory.of('full'), scrollIntoView: true });
}

/** Swap the whole text as one step, so undo brings the old text back. */
export function replaceAll(view: EditorView, code: string) {
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: code }, selection: { anchor: 0 } });
}
