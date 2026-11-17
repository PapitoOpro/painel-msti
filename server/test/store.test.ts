import { describe, expect, it } from 'vitest';
import { Store } from '../src/store.js';

describe('store', () => {
  it('marks_configured_disabled_sources_as_disabled', () => {
    const snap = new Store({ disabled: ['bomcontrole'] }).get();
    expect(snap.bomcontrole.status).toBe('disabled');
    expect(snap.wootdesk.status).toBe('down');
  });
});
