import { describe, expect, it } from 'vitest';
import { createMailer } from '../src/mailer.js';

describe('mailer', () => {
  it('message_contains_code_and_recipient', async () => {
    const messages: { to: string; from: string; text: string }[] = [];
    const fake = { sendMail: async (m: { to: string; from: string; text: string }) => void messages.push(m) };
    await createMailer('painel@mstiautomacao.com.br', fake).sendCode('gestor@mstiautomacao.com.br', '123456');
    expect(messages[0]).toMatchObject({ to: 'gestor@mstiautomacao.com.br', from: 'painel@mstiautomacao.com.br' });
    expect(messages[0]?.text).toContain('123456');
  });
});
