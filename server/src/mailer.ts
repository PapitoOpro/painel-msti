import nodemailer from 'nodemailer';
import type { Mailer } from './auth.js';
import type { Config } from './config.js';
import type { FechamentoMessage } from './desempenho/service.js';
import type { NoticeMessage } from './novidades/service.js';

interface Transport {
  sendMail(message: { from: string; to: string; cc?: string; bcc?: string; replyTo?: string; subject: string; text: string; html?: string }): Promise<unknown>;
}

export function createMailer(from: string, transport: Transport): Mailer {
  return {
    async sendCode(to: string, code: string): Promise<void> {
      await transport.sendMail({
        from,
        to,
        subject: 'Seu código de acesso ao Painel MSTI',
        text: `Seu código é ${code}. Ele vale por 10 minutos. Se não foi você, ignore este e-mail.`,
      });
    },
  };
}

/** Generic message sender (e.g. the monthly closing to finance). */
export function createSender(from: string, transport: Transport): (msg: FechamentoMessage) => Promise<void> {
  return async (msg) => {
    await transport.sendMail({ from, ...msg });
  };
}

/** Notice to a list of people in blind copy (nobody sees the others' addresses); addressed to the sender itself. */
export function createNoticeSender(from: string, transport: Transport): (msg: NoticeMessage) => Promise<void> {
  return async ({ bcc, ...msg }) => {
    await transport.sendMail({ from, to: from, bcc: bcc.join(', '), ...msg });
  };
}

function smtpTransport(smtp: Config['smtp']): Transport {
  return nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.port === 465,
    auth: { user: smtp.user, pass: smtp.pass },
  });
}

export function createSmtpMailer(smtp: Config['smtp']): Mailer {
  return createMailer(smtp.from, smtpTransport(smtp));
}

export function createSmtpSender(smtp: Config['smtp']): (msg: FechamentoMessage) => Promise<void> {
  return createSender(smtp.from, smtpTransport(smtp));
}

export function createSmtpNoticeSender(smtp: Config['smtp']): (msg: NoticeMessage) => Promise<void> {
  return createNoticeSender(smtp.from, smtpTransport(smtp));
}
