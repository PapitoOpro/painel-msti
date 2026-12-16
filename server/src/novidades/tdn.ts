import { z } from 'zod';

/** A TDN (Confluence) page as the panel keeps it. */
export interface TdnPage {
  id: string;
  title: string;
  /** Last edit, ISO 8601. */
  when: string;
  url: string;
}

/** One technical document (DT) of a release, under its "Inovação" or "Manutenção" page. */
export interface Topic {
  kind: string;
  title: string;
  url: string;
}

export interface TdnClient {
  /** The page and its ancestors, root first. */
  page(id: string): Promise<{ id: string; title: string; ancestors: { id: string; title: string }[] }>;
  /** Direct child pages, every page of results. */
  children(id: string): Promise<TdnPage[]>;
  /** A release's DTs: the release page only lists its sections ("Inovação PDV …", "Manutenção PDV …"), each with one page per DT. */
  topics(id: string): Promise<Topic[]>;
}

// TDN answers 403 to clients that do not look like a browser.
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const TIMEOUT_MS = 20_000;
const PAGE_SIZE = 100;
const MAX_PAGES = 20;

const idSchema = z.union([z.string(), z.number()]).transform(String).pipe(z.string().regex(/^\d{1,15}$/));
const ref = z.object({ id: idSchema, title: z.string() });
const pageSchema = ref.extend({ ancestors: z.array(ref).default([]) });
const childrenSchema = z.object({
  results: z.array(ref.extend({ version: z.object({ when: z.string() }) })),
  size: z.number(),
});

/** "Inovação PDV 4.2612.0003" -> "Inovação". */
export const sectionKind = (title: string): string => title.replace(/\s+PDV\b.*$/i, '').trim() || title.trim();
/** "DT PDV - Inclusão do Motor Food" -> "PDV - Inclusão do Motor Food". */
export const topicTitle = (title: string): string => title.replace(/^DT\s+/i, '').trim();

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

  const children = async (id: string): Promise<TdnPage[]> => {
    const out: TdnPage[] = [];
    for (let i = 0; i < MAX_PAGES; i++) {
      const data = await get(`${encodeURIComponent(id)}/child/page?limit=${PAGE_SIZE}&start=${i * PAGE_SIZE}&expand=version`, childrenSchema);
      for (const r of data.results) out.push({ id: r.id, title: r.title.trim(), when: r.version.when, url: pageUrl(r.id) });
      if (data.size < PAGE_SIZE) break;
    }
    return out;
  };

  return {
    page: (id) => get(`${encodeURIComponent(id)}?expand=ancestors`, pageSchema),
    children,
    async topics(id) {
      const out: Topic[] = [];
      for (const section of await children(id)) {
        const kind = sectionKind(section.title);
        for (const dt of await children(section.id)) out.push({ kind, title: topicTitle(dt.title), url: dt.url });
      }
      return out;
    },
  };
}
