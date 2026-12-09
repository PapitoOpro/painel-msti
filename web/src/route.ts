export type Route = 'portal' | 'painel' | 'desempenho';

/** O mesmo app atende a página inicial da área técnica (/) e o painel (/painel). */
export function routeOf(pathname: string): Route {
  if (/^\/painel\/?$/.test(pathname)) return 'painel';
  if (/^\/painel\/desempenho\/?$/.test(pathname)) return 'desempenho';
  return 'portal';
}

/** Para onde voltar depois do login; só caminhos deste domínio (nunca //host ou URL absoluta). */
export function safeNext(search: string): string | null {
  const next = new URLSearchParams(search).get('next');
  if (!next || !/^\/(?![/\\])[\w\-./]*$/.test(next)) return null;
  return next;
}
