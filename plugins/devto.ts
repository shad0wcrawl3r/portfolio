import { loadEnv, type Plugin } from 'vite';

/**
 * Fetches published dev.to articles at build time and exposes them as the
 * virtual module `virtual:devto-posts`.
 *
 * - With DEVTO_API_KEY set (a GitHub Actions secret in CI, or .env locally), it reads
 *   /api/articles/me/published, which is authoritative for the key's owner.
 * - Without a key it falls back to the public /api/articles?username= feed.
 * - If both fail (offline, rate-limited), it ships the `fallback` list so the
 *   build never breaks because dev.to is down.
 *
 * The key is only ever used here, in Node, during the build. It is never
 * written into the client bundle.
 */

export type DevtoPost = {
  id: number;
  title: string;
  url: string;
  description: string;
  publishedAt: string;
  tags: string[];
  readingMinutes: number;
  reactions: number;
  comments: number;
  /** Only returned to the article's owner, i.e. when DEVTO_API_KEY is set. */
  views: number | null;
};

type Options = {
  username: string;
  fallback?: DevtoPost[];
  limit?: number;
};

const VIRTUAL_ID = 'virtual:devto-posts';
const RESOLVED_ID = '\0' + VIRTUAL_ID;

type ApiArticle = {
  id: number;
  title: string;
  url: string;
  description?: string;
  published_at?: string;
  published_timestamp?: string;
  tag_list: string[] | string;
  reading_time_minutes?: number;
  positive_reactions_count?: number;
  public_reactions_count?: number;
  comments_count?: number;
  page_views_count?: number;
  published?: boolean;
};

function normalize(a: ApiArticle): DevtoPost {
  const tags = Array.isArray(a.tag_list)
    ? a.tag_list
    : a.tag_list.split(',').map((t) => t.trim()).filter(Boolean);
  return {
    id: a.id,
    title: a.title.trim(),
    url: a.url,
    description: (a.description ?? '').trim(),
    publishedAt: a.published_at ?? a.published_timestamp ?? '',
    tags,
    readingMinutes: a.reading_time_minutes ?? 0,
    reactions: a.public_reactions_count ?? a.positive_reactions_count ?? 0,
    comments: a.comments_count ?? 0,
    views: typeof a.page_views_count === 'number' ? a.page_views_count : null,
  };
}

export async function fetchPosts(username: string, apiKey: string | undefined, limit: number) {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.forem.api-v1+json',
    'User-Agent': 'portfolio-build',
  };
  let url: string;
  if (apiKey) {
    headers['api-key'] = apiKey;
    url = `https://dev.to/api/articles/me/published?per_page=${limit}`;
  } else {
    url = `https://dev.to/api/articles?username=${encodeURIComponent(username)}&per_page=${limit}`;
  }

  const res = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`dev.to responded ${res.status} ${res.statusText}`);
  const data = (await res.json()) as ApiArticle[];
  return data
    .filter((a) => a.published !== false)
    .map(normalize)
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

export function devtoPosts({ username, fallback = [], limit = 30 }: Options): Plugin {
  // Real env (CI secret) wins; otherwise read DEVTO_* from .env / .env.local.
  let envKey: string | undefined;
  let cached: { posts: DevtoPost[]; source: 'api' | 'public' | 'fallback'; fetchedAt: string } | undefined;

  async function load() {
    if (cached) return cached;
    const apiKey = (process.env.DEVTO_API_KEY ?? envKey)?.trim() || undefined;
    try {
      const posts = await fetchPosts(username, apiKey, limit);
      cached = { posts, source: apiKey ? 'api' : 'public', fetchedAt: new Date().toISOString() };
      console.log(`[devto] fetched ${posts.length} post(s) via ${apiKey ? 'API key' : 'public feed'}`);
    } catch (err) {
      // An authenticated failure (bad/revoked key) shouldn't hide posts the public feed can serve.
      if (apiKey) {
        try {
          const posts = await fetchPosts(username, undefined, limit);
          cached = { posts, source: 'public', fetchedAt: new Date().toISOString() };
          console.warn(`[devto] API key request failed (${(err as Error).message}); used public feed instead`);
          return cached;
        } catch {
          /* fall through to the static fallback */
        }
      }
      console.warn(`[devto] fetch failed (${(err as Error).message}); using ${fallback.length} fallback post(s)`);
      cached = { posts: fallback, source: 'fallback', fetchedAt: new Date().toISOString() };
    }
    return cached;
  }

  return {
    name: 'devto-posts',
    configResolved(config) {
      // Only the DEVTO_ prefix is loaded, and nothing from here is passed to the client.
      envKey = loadEnv(config.mode, config.envDir || config.root, 'DEVTO_').DEVTO_API_KEY;
    },
    resolveId(id) {
      if (id === VIRTUAL_ID) return RESOLVED_ID;
    },
    async load(id) {
      if (id !== RESOLVED_ID) return;
      const { posts, source, fetchedAt } = await load();
      return [
        `export const posts = ${JSON.stringify(posts)};`,
        `export const source = ${JSON.stringify(source)};`,
        `export const fetchedAt = ${JSON.stringify(fetchedAt)};`,
        `export const profileUrl = ${JSON.stringify(`https://dev.to/${username}`)};`,
      ].join('\n');
    },
  };
}
