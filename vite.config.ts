import { execSync } from 'node:child_process';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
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

// whisper.wasm runs on pthreads, which need SharedArrayBuffer, which needs a
// cross-origin isolated page. The dev server sends the headers itself; on
// GitHub Pages (no custom headers) public/whisper/coi-serviceworker.js adds them.
function crossOriginIsolateWhisper(): Plugin {
  return {
    name: 'coi-whisper',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.startsWith('/whisper')) {
          res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
          res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
        }
        next();
      });
    },
  };
}

// People paste secrets into /decode and /k8s, so the browser itself stops those pages from loading
// outside scripts or sending data anywhere but the visit counter. Only in the build:
// the dev server needs inline scripts.
function lockDownPages(): Plugin {
  const policy = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data:",
    "connect-src https://eu.i.posthog.com",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  return {
    name: 'csp-private-pages',
    apply: 'build',
    transformIndexHtml(_html, ctx) {
      if (!/^\/(decode|k8s)\//.test(ctx.path)) return;
      return [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' }];
    },
  };
}

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        tools: resolve(__dirname, 'tools/index.html'),
        whisper: resolve(__dirname, 'whisper/index.html'),
        mermaid: resolve(__dirname, 'mermaid/index.html'),
        decode: resolve(__dirname, 'decode/index.html'),
        k8s: resolve(__dirname, 'k8s/index.html'),
        // GitHub Pages serves dist/404.html for any path it can't find.
        notfound: resolve(__dirname, '404.html'),
      },
    },
  },
  server: { allowedHosts: ["sloth", "cardiac-skipper-wildland.ngrok-free.dev"] },
  define: {
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
    __BUILD_SHA__: JSON.stringify(process.env.GITHUB_SHA?.slice(0, 7) ?? gitSha()),
  },
  plugins: [
    react(),
    tailwindcss(),
    crossOriginIsolateWhisper(),
    lockDownPages(),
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
