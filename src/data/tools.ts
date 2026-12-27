export type Tool = { slug: string; href: string; description: string };

// To add a tool: give it a page, list the page in vite.config.ts, add it here.
export const tools: Tool[] = [
  {
    slug: 'k8s',
    href: '/k8s/',
    description: 'Read, fix and explain Kubernetes YAML. Decodes Secrets and cleans up kubectl output.',
  },
  {
    slug: 'decode',
    href: '/decode/',
    description: 'Decode, edit and sign JWTs, and convert base64 both ways.',
  },
  {
    slug: 'mermaid',
    href: '/mermaid/',
    description: 'Draw diagrams by typing or by clicking on them. Exports SVG, PNG and plain text.',
  },
  {
    slug: 'whisper',
    href: '/whisper/',
    description: 'Record or upload audio, then transcribe it or translate it into English.',
  },
];
