/** Chatwoot/WhatsApp uses the phone number as contact name when there is no profile name. */
export function looksLikePhone(name: string | null | undefined): boolean {
  if (!name) return false;
  return /^[+\d\s().-]+$/.test(name) && (name.match(/\d/g) ?? []).length >= 8;
}

export const safeName = (name: string | null | undefined): string | null => (name && !looksLikePhone(name) ? name : null);
