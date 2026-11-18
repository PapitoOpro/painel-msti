// Uso: node --env-file=.env scripts/probe-3cx.ts
const base = process.env.THREECX_URL?.trim();
const id = process.env.THREECX_CLIENT_ID?.trim();
const secret = process.env.THREECX_CLIENT_SECRET?.trim();
if (!base || !id || !secret) throw new Error('THREECX_* ausentes no .env');

const tokenRes = await fetch(`${base}/connect/token`, {
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: 'client_credentials' }),
});
console.log('token', tokenRes.status);
if (!tokenRes.ok) {
  console.log((await tokenRes.text()).slice(0, 200));
  process.exit(1);
}
const { access_token } = (await tokenRes.json()) as { access_token: string };
const h = { authorization: `Bearer ${access_token}` };

const meta = await fetch(`${base}/xapi/v1/$metadata`, { headers: h });
console.log('metadata', meta.status);
if (meta.ok) {
  const xml = await meta.text();
  const sets = [...xml.matchAll(/<EntitySet Name="([^"]+)"/g)].map((m) => m[1]);
  const fns = [...xml.matchAll(/<(?:Function|Action) Name="([^"]+)"/g)].map((m) => m[1]);
  console.log('ENTITYSETS', sets.join(','));
  console.log('FUNCTIONS', [...new Set(fns)].join(','));
}
