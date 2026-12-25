export type Tool = { slug: string; href: string; description: string; tech: string };

// To add a tool: give it a page, list the page in vite.config.ts, add it here.
export const tools: Tool[] = [
  {
    slug: 'decode',
    href: '/decode/',
    description: 'Decode and encode Kubernetes Secrets, base64 and JWTs. Checks and signs tokens too.',
    tech: 'Web Crypto',
  },
  {
    slug: 'mermaid',
    href: '/mermaid/',
    description: 'Draw diagrams by typing or by clicking on them. Exports SVG, PNG and plain text.',
    tech: 'Mermaid.js',
  },
  {
    slug: 'whisper',
    href: '/whisper/',
    description: 'Record or upload audio, then transcribe it or translate it into English.',
    tech: 'whisper.cpp',
  },
];
