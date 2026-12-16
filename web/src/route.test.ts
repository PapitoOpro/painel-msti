import { describe, expect, it } from 'vitest';
import { routeOf, safeNext } from './route';

describe('route', () => {
  it('painel_paths_open_the_dashboard_and_everything_else_the_portal', () => {
    expect(routeOf('/painel')).toBe('painel');
    expect(routeOf('/painel/')).toBe('painel');
    expect(routeOf('/')).toBe('portal');
    expect(routeOf('/qualquer')).toBe('portal');
  });

  it('meu_desempenho_has_its_own_route', () => {
    expect(routeOf('/painel/desempenho')).toBe('desempenho');
    expect(routeOf('/painel/desempenho/')).toBe('desempenho');
    expect(routeOf('/painel/desempenhox')).toBe('portal');
    expect(routeOf('/painel/equipe')).toBe('equipe');
    expect(routeOf('/painel/equipe/')).toBe('equipe');
  });

  it('cadastro_has_its_own_route', () => {
    expect(routeOf('/painel/cadastro')).toBe('cadastro');
    expect(routeOf('/painel/cadastro/')).toBe('cadastro');
    expect(routeOf('/painel/cadastrox')).toBe('portal');
  });

  it('coordenacao_has_its_own_route', () => {
    expect(routeOf('/painel/coordenacao')).toBe('coordenacao');
    expect(routeOf('/painel/coordenacao/')).toBe('coordenacao');
    expect(routeOf('/painel/coordenacaox')).toBe('portal');
  });

  it('novidades_has_its_own_route', () => {
    expect(routeOf('/painel/novidades')).toBe('novidades');
    expect(routeOf('/painel/novidades/')).toBe('novidades');
    expect(routeOf('/painel/novidadesx')).toBe('portal');
  });

  it('next_only_accepts_local_area_paths', () => {
    expect(safeNext('?next=/painel')).toBe('/painel');
    expect(safeNext('?next=/ferramentas/')).toBe('/ferramentas/');
    expect(safeNext('?next=//evil.com')).toBeNull();
    expect(safeNext('?next=https://evil.com')).toBeNull();
    expect(safeNext('?next=/\\evil.com')).toBeNull();
    expect(safeNext('')).toBeNull();
  });
});
