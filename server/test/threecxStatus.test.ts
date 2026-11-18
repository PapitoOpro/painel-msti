import { describe, expect, it } from 'vitest';
import { statusLabel } from '../src/collectors/threecx.js';

describe('statusLabel', () => {
  it('translates_known_3cx_profiles_to_portuguese', () => {
    expect(statusLabel('Available')).toBe('Disponível');
    expect(statusLabel('Away')).toBe('Ausente');
    expect(statusLabel('Out of office')).toBe('Fora do escritório');
    expect(statusLabel('Do not disturb')).toBe('Não perturbe');
  });

  it('custom_profiles_and_missing_values_have_readable_labels', () => {
    expect(statusLabel('Custom 2')).toBe('Personalizado');
    expect(statusLabel(null)).toBe('Desconhecido');
    expect(statusLabel(undefined)).toBe('Desconhecido');
  });

  it('unknown_profile_names_are_shown_as_is', () => {
    expect(statusLabel('Almoço')).toBe('Almoço');
  });
});
