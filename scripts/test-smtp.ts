// Uso: node --env-file=.env scripts/test-smtp.ts
import nodemailer from 'nodemailer';

const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;
if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASS || !SMTP_FROM) throw new Error('SMTP_* ausentes no .env');

const port = Number(SMTP_PORT);
const transport = nodemailer.createTransport({
  host: SMTP_HOST.trim(),
  port,
  secure: port === 465,
  auth: { user: SMTP_USER.trim(), pass: SMTP_PASS },
  connectionTimeout: 15000,
});

try {
  await transport.verify();
  console.log(`OK conexao/autenticacao host=${SMTP_HOST.trim()} port=${port} secure=${port === 465}`);
  const info = await transport.sendMail({
    from: SMTP_FROM.trim(),
    to: SMTP_USER.trim(),
    subject: 'Teste Painel MSTI',
    text: 'Teste de envio SMTP do Painel MSTI.',
  });
  console.log('OK enviado', info.accepted.length, 'aceito(s), rejeitados:', info.rejected.length);
} catch (err) {
  const e = err as { code?: string; responseCode?: number; message: string };
  console.log('ERRO', e.code ?? '', e.responseCode ?? '', e.message.replace(SMTP_PASS, '***'));
}
