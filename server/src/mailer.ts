import nodemailer from 'nodemailer';
import type { Mailer } from './auth.js';
import type { Config } from './config.js';

interface Transport {
  sendMail(message: { from: string; to: string; subject: string; text: string }): Promise<unknown>;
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

export function createSmtpMailer(smtp: Config['smtp']): Mailer {
  const transport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.port === 465,
    auth: { user: smtp.user, pass: smtp.pass },
  });
  return createMailer(smtp.from, transport);
}
