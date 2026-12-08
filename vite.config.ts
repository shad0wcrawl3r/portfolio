import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { devtoPosts } from './plugins/devto';

function gitSha() {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'dev';
  }
}

export default defineConfig({
  server: { allowedHosts: ["sloth", "cardiac-skipper-wildland.ngrok-free.dev"] },
  define: {
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
    __BUILD_SHA__: JSON.stringify(process.env.GITHUB_SHA?.slice(0, 7) ?? gitSha()),
  },
  plugins: [
    react(),
    tailwindcss(),
    devtoPosts({
      username: 'shad0wcrawl3r',
      // Shipped only if dev.to can't be reached at build time.
      fallback: [
        {
          id: 0,
          title: 'Setting up a Homelab: Part 1 Proxmox and LetsEncrypt',
          url: 'https://dev.to/shad0wcrawl3r/setting-up-a-homelab-part-1-proxmox-and-letsencrypt-3jn8',
          description: '',
          publishedAt: '2024-04-26T13:51:40Z',
          tags: ['homelab', 'proxmox', 'letsencrypt', 'learning'],
          readingMinutes: 3,
          reactions: 26,
          comments: 0,
          views: null,
        },
      ],
    }),
  ],
});
