// Uso: node --env-file=.env scripts/probe-3cx-data.ts  (imprime so formato, nunca valores pessoais)
const base = process.env.THREECX_URL!.trim();
const tr = await fetch(`${base}/connect/token`, {
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ client_id: process.env.THREECX_CLIENT_ID!.trim(), client_secret: process.env.THREECX_CLIENT_SECRET!.trim(), grant_type: 'client_credentials' }),
});
const h = { authorization: `Bearer ${((await tr.json()) as { access_token: string }).access_token}` };

async function show(name: string, path: string): Promise<void> {
  const res = await fetch(`${base}/xapi/v1/${path}`, { headers: h });
  const text = await res.text();
  let out = `${res.status} ${name}`;
  try {
    const j = JSON.parse(text) as { value?: Record<string, unknown>[] } & Record<string, unknown>;
    const rows = j.value;
    if (Array.isArray(rows)) out += ` rows=${rows.length} keys=${Object.keys(rows[0] ?? {}).join(',')}`;
    else out += ` keys=${Object.keys(j).join(',')}`;
  } catch {
    out += ` ${text.slice(0, 120)}`;
  }
  console.log(out);
}

await show('ActiveCalls', 'ActiveCalls');
await show('Queues', 'Queues?$select=Id,Number,Name&$top=5');
await show('Users', 'Users?$top=1');
await show('CallHistoryView', 'CallHistoryView?$top=1');
await show('QueuePerformanceOverview', 'QueuePerformanceOverview?$top=1');
