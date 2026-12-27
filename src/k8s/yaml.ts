import { StreamLanguage } from '@codemirror/language';

/** Just enough YAML to colour keys, strings and comments. */
export const yaml = StreamLanguage.define({
  name: 'yaml',
  token(s) {
    if (s.eatSpace()) return null;
    if (s.match(/^#.*/)) return 'comment';
    if (s.match(/^(---|\.\.\.)$/)) return 'operator';
    if (s.match(/^("[^"]*"|[\w./-]+)(?=\s*:(\s|$))/)) return 'keyword';
    if (s.match(/^("(?:[^"\\]|\\.)*"?|'[^']*'?)/)) return 'string';
    if (s.match(/^[-:{}[\],|>]/)) return 'operator';
    s.match(/^[^\s{}[\],]+/) || s.next();
    return null;
  },
});
