import { describe, expect, it } from 'vitest';
import { createMailer, createSender } from '../src/mailer.js';

describe('mailer', () => {
  it('message_contains_code_and_recipient', async () => {
    const messages: { to: string; from: string; text: string }[] = [];
    const fake = { sendMail: async (m: { to: string; from: string; text: string }) => void messages.push(m) };
    await createMailer('painel@mstiautomacao.com.br', fake).sendCode('gestor@mstiautomacao.com.br', '123456');
    expect(messages[0]).toMatchObject({ to: 'gestor@mstiautomacao.com.br', from: 'painel@mstiautomacao.com.br' });
    expect(messages[0]?.text).toContain('123456');
  });

  it('sender_passes_html_cc_and_reply_to', async () => {
    const messages: unknown[] = [];
    const fake = { sendMail: async (m: unknown) => void messages.push(m) };
    await createSender('painel@mstiautomacao.com.br', fake)({ to: 'fin@x.com', cc: 'socio@x.com', replyTo: 'socio@x.com', subject: 'S', text: 'T', html: '<p>T</p>' });
    expect(messages[0]).toEqual({ from: 'painel@mstiautomacao.com.br', to: 'fin@x.com', cc: 'socio@x.com', replyTo: 'socio@x.com', subject: 'S', text: 'T', html: '<p>T</p>' });
  });
});
