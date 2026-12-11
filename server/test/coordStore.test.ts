import { mkdtempSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { logger } from '../src/logger.js';
import { CoordStore, DELIVERY_IDS } from '../src/desempenho/coordStore.js';
import { SITUATIONS } from '../src/desempenho/status.js';

const sp = (iso: string): Date => new Date(`${iso}-03:00`);
const file = (): string => join(mkdtempSync(join(tmpdir(), 'coord-')), 'coordenacao.json');
const pending = { status: 'pendente', obs: '', by: null, at: null };

describe('CoordStore', () => {
  it('empty_month_has_pending_deliveries', () => {
    const m = new CoordStore(file()).month('2026-12');
    expect(m.equipe).toBeNull();
    expect(m.backlog).toBeNull();
    expect(Object.keys(m.entregas)).toEqual(DELIVERY_IDS);
    for (const id of DELIVERY_IDS) expect(m.entregas[id]).toEqual(pending);
  });

  it('mark_persists_across_instances', () => {
    const f = file();
    const at = sp('2026-12-09T10:00:00');
    new CoordStore(f).mark('2026-12', 'relatorio', 'cumprida', 'ok', 'socio@msti.com', at);
    const m = new CoordStore(f).month('2026-12');
    expect(m.entregas.relatorio).toEqual({ status: 'cumprida', obs: 'ok', by: 'socio@msti.com', at: at.toISOString() });
    expect(m.entregas.treinamentos).toEqual(pending);
  });

  it('record_team_and_backlog_keep_last_value_per_month', () => {
    const f = file();
    const s = new CoordStore(f);
    s.recordTeam('2026-11', 80, { a: 80 }, sp('2026-11-30T20:00:00'));
    s.recordTeam('2026-12', 50, { a: 50, b: null }, sp('2026-12-05T10:00:00'));
    s.recordTeam('2026-12', 70, { a: 90, b: null }, sp('2026-12-06T10:00:00'));
    s.recordBacklog('2026-12', 4, sp('2026-12-05T10:00:00'));
    s.recordBacklog('2026-12', 6, sp('2026-12-06T10:00:00'));
    for (const store of [s, new CoordStore(f)]) {
      expect(store.month('2026-12').equipe).toEqual({ media: 70, pessoas: { a: 90, b: null }, at: sp('2026-12-06T10:00:00').toISOString() });
      expect(store.month('2026-12').backlog).toEqual({ count: 6, at: sp('2026-12-06T10:00:00').toISOString() });
      expect(store.month('2026-11').equipe?.media).toBe(80);
      expect(store.month('2026-11').backlog).toBeNull();
    }
  });

  it('unchanged_values_do_not_rewrite_file', () => {
    const f = file();
    const s = new CoordStore(f);
    s.recordBacklog('2026-12', 3, sp('2026-12-05T10:00:00'));
    s.recordTeam('2026-12', 60, { a: 60 }, sp('2026-12-05T10:00:00'));
    const old = new Date('2020-01-01T00:00:00Z');
    utimesSync(f, old, old);
    const before = statSync(f).mtimeMs;
    s.recordBacklog('2026-12', 3, sp('2026-12-06T10:00:00'));
    s.recordTeam('2026-12', 60, { a: 60 }, sp('2026-12-06T10:00:00'));
    expect(statSync(f).mtimeMs).toBe(before);
    expect(s.month('2026-12').backlog?.at).toBe(sp('2026-12-06T10:00:00').toISOString());
    expect(s.month('2026-12').equipe?.at).toBe(sp('2026-12-06T10:00:00').toISOString());
  });

  it('records_and_reloads_metas', () => {
    const f = file();
    const metas = { a: { prazo: { value: 91, situation: 'atingida' as const, fewCases: false }, respondidas: { value: null, situation: null, fewCases: true } } };
    new CoordStore(f).recordTeam('2026-12', 70, { a: 70 }, sp('2026-12-06T10:00:00'), metas);
    expect(new CoordStore(f).month('2026-12').equipe?.metas).toEqual(metas);
  });

  it('reloads_every_situation', () => {
    const f = file();
    const metas = Object.fromEntries(SITUATIONS.map((sit) => [sit, { prazo: { value: 1, situation: sit, fewCases: false } }]));
    new CoordStore(f).recordTeam('2026-12', 70, { a: 70 }, sp('2026-12-06T10:00:00'), metas);
    expect(new CoordStore(f).month('2026-12').equipe?.metas).toEqual(metas);
  });

  it('loads_month_saved_without_metas', () => {
    const f = file();
    writeFileSync(f, JSON.stringify({ meses: { '2026-11': { equipe: { media: 80, pessoas: { a: 80 }, at: '2026-11-30T23:00:00.000Z' } } } }));
    const e = new CoordStore(f).month('2026-11').equipe!;
    expect(e.media).toBe(80);
    expect(e.metas).toBeUndefined();
  });

  it('saves_when_only_metas_change', () => {
    const f = file();
    const s = new CoordStore(f);
    const snap = (value: number) => ({ a: { prazo: { value, situation: 'atingida' as const, fewCases: false } } });
    s.recordTeam('2026-12', 60, { a: 60 }, sp('2026-12-05T10:00:00'), snap(90));
    s.recordTeam('2026-12', 60, { a: 60 }, sp('2026-12-06T10:00:00'), snap(95));
    expect(new CoordStore(f).month('2026-12').equipe?.metas?.a?.prazo?.value).toBe(95);
  });

  it('month_returns_a_copy', () => {
    const s = new CoordStore(file());
    s.recordTeam('2026-12', 60, { a: 60 }, sp('2026-12-05T10:00:00'));
    const m = s.month('2026-12');
    m.entregas.relatorio.status = 'cumprida';
    m.equipe!.pessoas.a = 1;
    expect(s.month('2026-12').entregas.relatorio.status).toBe('pendente');
    expect(s.month('2026-12').equipe?.pessoas.a).toBe(60);
  });

  it('corrupt_file_starts_empty', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const f = file();
    writeFileSync(f, '{');
    const m = new CoordStore(f).month('2026-12');
    expect(m.equipe).toBeNull();
    expect(m.entregas.backlog).toEqual(pending);
    expect(warn).toHaveBeenCalled();
    writeFileSync(f, '{"meses": 3}');
    expect(new CoordStore(f).month('2026-12').backlog).toBeNull();
    warn.mockRestore();
  });

  it('corrupt_file_is_set_aside_not_destroyed', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const f = file();
    const dir = join(f, '..');
    writeFileSync(f, '{"meses": 3}');
    const m = new CoordStore(f).month('2026-12');
    expect(m.equipe).toBeNull();
    const aside = readdirSync(dir).filter((n) => n.startsWith('coordenacao.json.corrupt-'));
    expect(aside).toHaveLength(1);
    expect(readFileSync(join(dir, aside[0]!), 'utf8')).toBe('{"meses": 3}');
    warn.mockRestore();
  });

  it('mark_save_failure_rolls_back_memory', () => {
    const missing = join(mkdtempSync(join(tmpdir(), 'coord-')), 'nao-existe', 'coordenacao.json');
    const s = new CoordStore(missing);
    expect(() => s.mark('2026-12', 'relatorio', 'cumprida', 'x', 'socio@msti.com', sp('2026-12-09T10:00:00'))).toThrow();
    expect(s.month('2026-12').entregas.relatorio).toEqual(pending);
  });

  it('record_sent_persists_and_old_files_load_without_it', () => {
    const f = file();
    writeFileSync(f, JSON.stringify({ meses: { '2026-11': { equipe: null, backlog: null, entregas: {} } } }));
    const s = new CoordStore(f);
    expect(s.month('2026-11').envio).toBeNull();
    const at = sp('2026-12-02T10:00:00');
    s.recordSent('2026-11', 'socio@msti.com', at);
    expect(new CoordStore(f).month('2026-11').envio).toEqual({ by: 'socio@msti.com', at: at.toISOString() });
  });
});
