/// <reference types="vite/client" />

declare const __BUILD_TIME__: string;
declare const __BUILD_SHA__: string;

declare module 'virtual:devto-posts' {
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
    views: number | null;
  };
  export const posts: DevtoPost[];
  export const source: 'api' | 'public' | 'fallback';
  export const fetchedAt: string;
  export const profileUrl: string;
}
