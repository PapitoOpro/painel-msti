// Uso: node --env-file=.env scripts/probe-3cx-data2.ts (nao imprime numeros de telefone nem credenciais)
const base = process.env.THREECX_URL!.trim();
const tr = await fetch(`${base}/connect/token`, {
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ client_id: process.env.THREECX_CLIENT_ID!.trim(), client_secret: process.env.THREECX_CLIENT_SECRET!.trim(), grant_type: 'client_credentials' }),
});
const h = { authorization: `Bearer ${((await tr.json()) as { access_token: string }).access_token}` };
const get = async (p: string) => {
  const r = await fetch(`${base}/xapi/v1/${p}`, { headers: h });
  return { status: r.status, text: await r.text() };
};
const rows = (t: string) => (JSON.parse(t) as { value: Record<string, unknown>[] }).value;

const ac = await get('ActiveCalls');
console.log('ActiveCalls', ac.status, 'statuses=', [...new Set(rows(ac.text).map((c) => c.Status))].join('|'));

const q = await get('Queues?$select=Id,Number,Name');
console.log('Queues', q.status, rows(q.text).map((x) => `${x.Number}:${x.Name}`).join(', '));

const u = await get('Users?$select=Number,DisplayName,IsRegistered,CurrentProfileName,QueueStatus,Enabled');
const us = rows(u.text);
console.log('Users', u.status, 'n=', us.length, 'profiles=', [...new Set(us.map((x) => x.CurrentProfileName))].join('|'), 'queueStatus=', [...new Set(us.map((x) => x.QueueStatus))].join('|'), 'registered=', us.filter((x) => x.IsRegistered).length);

const to = new Date();
const from = new Date(to.getTime() - 24 * 3_600_000);
const iso = (d: Date) => d.toISOString().replace(/\.\d+Z$/, 'Z');
for (const fn of [
  `ReportAbandonedQueueCalls/Pbx.GetAbandonedQueueCallsData(periodFrom=${iso(from)},periodTo=${iso(to)},queueDns='',waitInterval='0:00:00')`,
  `ReportCallLogData/Pbx.GetCallLogData(periodFrom=${iso(from)},periodTo=${iso(to)},sourceType=0,sourceFilter='',destinationType=0,destinationFilter='',callsType=0,callTimeFilterType=0,callTimeFilterFrom='0:00:00',callTimeFilterTo='0:00:00',hidePcalls=false)?$top=1`,
]) {
  const r = await get(fn);
  console.log(r.status, fn.split('(')[0], r.status === 200 ? `keys=${Object.keys(rows(r.text)[0] ?? {}).join(',')} n=${rows(r.text).length}` : r.text.slice(0, 160));
}
