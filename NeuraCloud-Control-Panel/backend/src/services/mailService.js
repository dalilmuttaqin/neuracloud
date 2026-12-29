import path from 'node:path';
import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

export const mailEnabled = () => Boolean(env.SMTP_HOST);
let transport;
const getTransport = () => (transport ??= nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  secure: env.SMTP_PORT === 465,
  auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
}));

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function renderMail({ title, greeting, lines = [], action, footer }) {
  return `<!doctype html><html lang="id"><body style="margin:0;background:#eef6fd;font-family:'Plus Jakarta Sans',Segoe UI,Arial,sans-serif;color:#0b1b33">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:560px;background:#fff;border-radius:20px;overflow:hidden" cellpadding="0" cellspacing="0">
<tr><td style="background:#0a7cf5;padding:20px 32px"><img src="cid:logo" width="56" height="56" alt="NeuraCloud" style="display:inline-block;border-radius:14px;vertical-align:middle"><span style="color:#fff;font-size:20px;font-weight:800;padding-left:14px;vertical-align:middle">NeuraCloud</span></td></tr>
<tr><td style="padding:32px"><h1 style="margin:0 0 16px;font-size:22px;line-height:1.3">${esc(title)}</h1>
${greeting ? `<p style="margin:0 0 12px;line-height:1.6">${esc(greeting)}</p>` : ''}
${lines.map((l) => `<p style="margin:0 0 12px;line-height:1.6;color:#33475f">${esc(l)}</p>`).join('')}
${action ? `<p style="margin:24px 0"><a href="${esc(action.url)}" style="background:#0a7cf5;color:#fff;text-decoration:none;font-weight:700;padding:13px 22px;border-radius:12px;display:inline-block">${esc(action.label)}</a></p><p style="margin:0;font-size:13px;color:#5b6f88;word-break:break-all">${esc(action.url)}</p>` : ''}
</td></tr><tr><td style="padding:18px 32px;background:#f5f9fd;font-size:13px;color:#5b6f88">${esc(footer || 'Email ini dikirim otomatis oleh NeuraCloud.')}</td></tr></table></td></tr></table></body></html>`;
}

export async function sendMail({ to, subject, ...content }) {
  if (!mailEnabled()) return { skipped: true };
  const text = [content.title, content.greeting, ...(content.lines ?? []), content.action?.url].filter(Boolean).join('\n\n');
  await getTransport().sendMail({
    from: env.SMTP_FROM, to, subject, text, html: renderMail(content),
    attachments: [{ filename: 'neuracloud.png', path: path.join(env.root, 'src/assets/logo-mark.png'), cid: 'logo' }],
  });
  return { sent: true };
}
export const verifyMail = () => getTransport().verify();
