import { z } from 'zod';

/** A TDN (Confluence) page as the panel keeps it. */
export interface TdnPage {
  id: string;
  title: string;
  /** Last edit, ISO 8601. */
  when: string;
  url: string;
}

export interface TdnClient {
  /** The page and its ancestors, root first. */
  page(id: string): Promise<{ id: string; title: string; ancestors: { id: string; title: string }[] }>;
  /** Direct child pages, every page of results. */
  children(id: string): Promise<TdnPage[]>;
  /** The start of the page's text, without markup. */
  excerpt(id: string): Promise<string>;
}

// TDN answers 403 to clients that do not look like a browser.
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const TIMEOUT_MS = 20_000;
const PAGE_SIZE = 100;
const MAX_PAGES = 20;
const EXCERPT_CHARS = 300;

const idSchema = z.union([z.string(), z.number()]).transform(String).pipe(z.string().regex(/^\d{1,15}$/));
const ref = z.object({ id: idSchema, title: z.string() });
const pageSchema = ref.extend({ ancestors: z.array(ref).default([]) });
const childrenSchema = z.object({
  results: z.array(ref.extend({ version: z.object({ when: z.string() }) })),
  size: z.number(),
});
const bodySchema = z.object({ body: z.object({ view: z.object({ value: z.string() }) }) });

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Plain text of an HTML fragment, cut at a word near `max` characters. */
export function plainText(html: string, max = EXCERPT_CHARS): string {
  const text = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ' ';
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export function createTdnClient(baseUrl: string, fetchFn: typeof fetch = fetch): TdnClient {
  const base = baseUrl.replace(/\/+$/, '');

  const get = async <T>(path: string, schema: z.ZodType<T>): Promise<T> => {
    const res = await fetchFn(`${base}/rest/api/content/${path}`, {
      headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`tdn: http ${res.status}`);
    const parsed = schema.safeParse(await res.json());
    if (!parsed.success) throw new Error('tdn: unexpected response');
    return parsed.data;
  };

  const pageUrl = (id: string): string => `${base}/pages/viewpage.action?pageId=${id}`;

  return {
    page: (id) => get(`${encodeURIComponent(id)}?expand=ancestors`, pageSchema),

    async children(id) {
      const out: TdnPage[] = [];
      for (let i = 0; i < MAX_PAGES; i++) {
        const data = await get(`${encodeURIComponent(id)}/child/page?limit=${PAGE_SIZE}&start=${i * PAGE_SIZE}&expand=version`, childrenSchema);
        for (const r of data.results) out.push({ id: r.id, title: r.title.trim(), when: r.version.when, url: pageUrl(r.id) });
        if (data.size < PAGE_SIZE) break;
      }
      return out;
    },

    async excerpt(id) {
      const data = await get(`${encodeURIComponent(id)}?expand=body.view`, bodySchema);
      return plainText(data.body.view.value);
    },
  };
}
