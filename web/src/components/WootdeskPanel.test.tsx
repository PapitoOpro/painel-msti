import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConversationRow } from './ConversationRow';
import { WootdeskPanel } from './WootdeskPanel';
import { hasNewAlert, titleFor } from '../hooks/useAlerts';
import type { WootdeskData } from '../types';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const base: WootdeskData = {
  open: 12,
  unassigned: 2,
  firstResponseAvgSec: 600,
  byAgent: [{ name: 'Rildo', open: 5 }],
  agentsStatus: [
    { name: 'Rildo', status: 'online' },
    { name: 'Thiago', status: 'busy' },
    { name: 'Gabriela', status: 'offline' },
  ],
  statusEvents: [],
  sla: {
    limitMin: 10,
    overdue: [{ id: 101, contact: 'Cliente A', assignee: 'Rildo', waitingMin: 15 }],
    near: [{ id: 102, contact: 'Cliente B', assignee: 'Thiago', waitingMin: 8 }],
    backlog: [{ id: 201, contact: 'Cliente X', assignee: 'Thiago', waitingMin: 2000 }],
    groups: [{ id: 301, contact: 'Grupo Tecnico', assignee: null, waitingMin: 3 }],
    outsideHours: { count: 3, oldestAt: '2026-11-15T23:00:00.000Z', conversations: [{ id: 105, contact: 'Cliente E', assignee: null, waitingMin: 0 }] },
  },
};

describe('WootdeskPanel', () => {
  it('shows_overdue_banner_outside_hours_block_and_team_counts', () => {
    render(<WootdeskPanel data={base} />);
    expect(screen.getByText(/1 fora do prazo/i)).toBeTruthy();
    expect(screen.getByText(/1 perto do limite/i)).toBeTruthy();
    expect(screen.getByText(/Fora do horário/i)).toBeTruthy();
    expect(screen.getByText(/3 a tratar/i)).toBeTruthy();
    expect(screen.getByText(/Online · 2 de 3/i)).toBeTruthy();
  });

  it('all_on_time_shows_success_message', () => {
    render(<WootdeskPanel data={{ ...base, sla: { ...base.sla, overdue: [], near: [] } }} />);
    expect(screen.getByText(/Tudo no prazo/i)).toBeTruthy();
  });

  it('recent_status_change_is_highlighted_older_is_not', () => {
    const now = Date.parse('2026-11-20T13:00:00Z');
    const data = {
      ...base,
      statusEvents: [
        { name: 'Rildo', from: 'online' as const, to: 'offline' as const, ts: '2026-11-20T12:58:00Z' },
        { name: 'Thiago', from: 'busy' as const, to: 'online' as const, ts: '2026-11-20T12:30:00Z' },
      ],
    };
    render(<WootdeskPanel data={data} now={() => now} />);
    expect(screen.getByText(/Rildo ficou OFFLINE/i)).toBeTruthy();
    expect(screen.queryByText(/Thiago voltou ONLINE/i)).toBeNull();
  });

  it('backlog_is_listed_separately_and_does_not_inflate_the_overdue_banner', () => {
    render(<WootdeskPanel data={base} />);
    expect(screen.getByText(/1 fora do prazo/i)).toBeTruthy();
    expect(screen.getByText(/Fila antiga · 1/i)).toBeTruthy();
  });

  it('groups_block_shows_shared_group_conversations', () => {
    render(<WootdeskPanel data={base} />);
    expect(screen.getByText(/Grupos · 1/i)).toBeTruthy();
  });

  it('no_backlog_or_groups_blocks_when_empty', () => {
    render(<WootdeskPanel data={{ ...base, sla: { ...base.sla, backlog: [], groups: [] } }} />);
    expect(screen.queryByText(/Fila antiga/i)).toBeNull();
    expect(screen.queryByText(/Grupos ·/i)).toBeNull();
  });

  it('no_outside_hours_block_content_when_zero', () => {
    render(<WootdeskPanel data={{ ...base, sla: { ...base.sla, outsideHours: { count: 0, oldestAt: null, conversations: [] } } }} />);
    expect(screen.queryByText(/a tratar/i)).toBeNull();
  });
});

describe('ConversationRow', () => {
  const conv = { id: 5, contact: 'Cliente A', assignee: 'Rildo', waitingMin: 15 };

  it('does_not_fetch_messages_until_opened', () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    render(<ConversationRow conv={conv} />);
    expect(f).not.toHaveBeenCalled();
  });

  it('opening_fetches_and_renders_messages', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify([{ out: false, who: 'Cliente A', ts: 1, text: 'preciso de ajuda' }]), { status: 200 }));
    vi.stubGlobal('fetch', f);
    render(<ConversationRow conv={conv} />);
    fireEvent.click(screen.getByRole('button', { name: /conversa 5/i }));
    await waitFor(() => expect(screen.getByText('preciso de ajuda')).toBeTruthy());
    expect(f).toHaveBeenCalledWith('/api/conversations/5/messages');
  });

  it('shows_error_when_messages_unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 502 })));
    render(<ConversationRow conv={conv} />);
    fireEvent.click(screen.getByRole('button', { name: /conversa 5/i }));
    await waitFor(() => expect(screen.getByText(/Não foi possível carregar/i)).toBeTruthy());
  });
});

describe('alerts', () => {
  it('titleFor_reports_overdue_count_or_all_clear', () => {
    expect(titleFor(base)).toContain('1 fora do prazo');
    expect(titleFor({ ...base, sla: { ...base.sla, overdue: [] } })).toContain('Tudo no prazo');
  });

  it('hasNewAlert_true_for_new_overdue_id_or_new_status_event_only', () => {
    expect(hasNewAlert(null, base)).toBe(false);
    expect(hasNewAlert(base, base)).toBe(false);
    const more = { ...base, sla: { ...base.sla, overdue: [...base.sla.overdue, { id: 200, contact: null, assignee: null, waitingMin: 11 }] } };
    expect(hasNewAlert(base, more)).toBe(true);
    const ev = { ...base, statusEvents: [{ name: 'Rildo', from: 'online' as const, to: 'offline' as const, ts: '2026-11-20T12:58:00Z' }] };
    expect(hasNewAlert(base, ev)).toBe(true);
  });
});
