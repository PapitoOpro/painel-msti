import { z } from 'zod';
import type { Config } from '../config.js';
import { safeName } from '../privacy.js';
import type { ChatMessage } from '../types.js';

const MAX_MESSAGES = 6;
const MAX_TEXT = 240;

const schema = z.object({
  payload: z.array(
    z.object({
      message_type: z.number(),
      private: z.boolean().optional(),
      content: z.string().nullable().optional(),
      created_at: z.number(),
      sender: z.object({ name: z.string().nullable().optional() }).nullable().optional(),
      attachments: z.array(z.unknown()).nullable().optional(),
    }),
  ),
});

/**
 * Last public messages of one conversation, fetched on demand.
 * Never exposes phone numbers, attachment URLs or internal notes; nothing is cached or logged.
 */
export function createMessagesFetcher(cfg: Config, fetchFn: typeof fetch = fetch): (id: number) => Promise<ChatMessage[]> {
  const { url, accountId, token } = cfg.wootdesk;
  return async (id: number): Promise<ChatMessage[]> => {
    const res = await fetchFn(`${url}/api/v1/accounts/${accountId}/conversations/${id}/messages`, {
      headers: { api_access_token: token },
    });
    if (!res.ok) throw new Error(`wootdesk http ${res.status} messages`);
    const parsed = schema.safeParse(await res.json());
    if (!parsed.success) throw new Error('wootdesk unexpected response messages');
    return parsed.data.payload
      .filter((m) => !m.private && m.message_type < 2)
      .slice(-MAX_MESSAGES)
      .map((m) => ({
        out: m.message_type === 1,
        who: safeName(m.sender?.name) ?? (m.message_type === 1 ? 'Atendimento' : 'Cliente'),
        ts: m.created_at * 1000,
        text: (m.content ?? (m.attachments && m.attachments.length > 0 ? '[anexo]' : '')).slice(0, MAX_TEXT),
      }));
  };
}
