// Uso: node --env-file=.env scripts/probe-wootdesk.ts
// Chama endpoints candidatos do Wootdesk (Chatwoot), grava fixtures sem dados pessoais.
import { mkdirSync, writeFileSync } from 'node:fs';

const base = process.env.WOOTDESK_URL;
const account = process.env.WOOTDESK_ACCOUNT_ID;
const token = process.env.WOOTDESK_TOKEN;
if (!base || !account || !token) throw new Error('WOOTDESK_URL/ACCOUNT_ID/TOKEN ausentes no .env');

const PII_KEYS = new Set(['email', 'phone_number', 'thumbnail', 'avatar_url', 'availability_status_text', 'custom_attributes', 'additional_attributes', 'identifier']);

function redact(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(redact);
  if (v && typeof v === 'object') {
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>)
        .filter(([k]) => !PII_KEYS.has(k))
        .map(([k, val]) => [k, redact(val)]),
    );
  }
  return v;
}

const now = Math.floor(Date.now() / 1000);
const since = now - 7 * 86400;
const a = `/api/v1/accounts/${account}`;
const a2 = `/api/v2/accounts/${account}`;

const endpoints: Record<string, string> = {
  conversations_meta_open: `${a}/conversations/meta?status=open`,
  agents: `${a}/agents`,
  reports_summary: `${a2}/reports/summary?type=account&since=${since}&until=${now}`,
  summary_by_agent: `${a2}/summary_reports/agent?since=${since}&until=${now}`,
  conversations_open_page1: `${a}/conversations?status=open&assignee_type=all&page=1`,
};

mkdirSync('server/test/fixtures', { recursive: true });
for (const [name, path] of Object.entries(endpoints)) {
  try {
    const res = await fetch(base + path, { headers: { api_access_token: token } });
    const text = await res.text();
    let body: unknown = text.slice(0, 200);
    try {
      body = JSON.parse(text);
    } catch {
      /* resposta nao-JSON */
    }
    console.log(`${res.status} ${name}`);
    if (res.ok) writeFileSync(`server/test/fixtures/wootdesk_${name}.json`, JSON.stringify(redact(body), null, 2));
  } catch (err) {
    console.log(`ERR ${name}: ${(err as Error).message}`);
  }
}
