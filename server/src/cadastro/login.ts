import type { Mailbox } from '../collectors/bomcontroleMailboxes.js';

export interface LoginRules {
  isAdmin(email: string): boolean;
  canLogin(email: string): boolean;
}

/**
 * Who may log in: the fixed admins always; everyone else while listed in the registry.
 * An unreadable registry leaves only the admins in (reported through onError).
 */
export function makeLoginRules(adminEmails: string[], load: () => Mailbox[], onError: (err: unknown) => void = () => undefined): LoginRules {
  const admins = new Set(adminEmails.map((e) => e.toLowerCase()));
  const isAdmin = (email: string): boolean => admins.has(email.toLowerCase());
  const canLogin = (email: string): boolean => {
    if (isAdmin(email)) return true;
    const e = email.toLowerCase();
    try {
      return load().some((m) => m.email === e);
    } catch (err) {
      onError(err);
      return false;
    }
  };
  return { isAdmin, canLogin };
}
