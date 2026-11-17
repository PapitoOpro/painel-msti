import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { SourceCard } from './SourceCard';

describe('SourceCard', () => {
  afterEach(cleanup);

  it('down_source_renders_unavailable_with_last_update_time', () => {
    render(
      <SourceCard title="3CX" state={{ status: 'down', data: null, updatedAt: '2026-11-17T15:30:00Z' }}>
        {() => <p>dados</p>}
      </SourceCard>,
    );
    expect(screen.getByText(/indisponível/i)).toBeTruthy();
    expect(screen.getByText(/última atualização/i)).toBeTruthy();
    expect(screen.queryByText('dados')).toBeNull();
  });

  it('ok_source_renders_children', () => {
    render(
      <SourceCard title="3CX" state={{ status: 'ok', data: { n: 1 }, updatedAt: '2026-11-17T15:30:00Z' }}>
        {() => <p>dados</p>}
      </SourceCard>,
    );
    expect(screen.getByText('dados')).toBeTruthy();
  });

  it('disabled_source_renders_coming_soon', () => {
    render(
      <SourceCard title="Bom Controle" state={{ status: 'disabled', data: null, updatedAt: null }}>
        {() => <p>dados</p>}
      </SourceCard>,
    );
    expect(screen.getByText(/em breve/i)).toBeTruthy();
    expect(screen.queryByText(/indisponível/i)).toBeNull();
  });
});
