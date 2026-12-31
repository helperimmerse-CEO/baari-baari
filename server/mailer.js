import { EmailLog } from './models.js';

let cachedTransporter = null;

async function getTransporter() {
  if (cachedTransporter) return cachedTransporter;
  const host = process.env.SMTP_HOST || (process.env.GMAIL_USER ? 'smtp.gmail.com' : '');
  const user = process.env.SMTP_USER || process.env.GMAIL_USER || '';
  const pass = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || '';
  if (!host || !user || !pass) return null;

  try {
    const nodemailer = await import('nodemailer');
    const port = Number(process.env.SMTP_PORT) || 465;
    cachedTransporter = nodemailer.default.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    });
    return cachedTransporter;
  } catch (err) {
    console.warn('📧 nodemailer not installed (run: npm install nodemailer) — logging email only:', err.message);
    return null;
  }
}

export async function sendEmail({ to, subject, body, salonId = null }) {
  const cleanTo = String(to || '').trim();
  if (!cleanTo) {
    return EmailLog.create({ to: 'missing@email', subject, body, status: 'logged', salonId, error: 'Recipient email missing' });
  }
  const transporter = await getTransporter();
  if (!transporter) {
    console.log(
      `📧 [EMAIL LOGGED — Set free Gmail SMTP_USER + SMTP_PASS (App Password) to auto-deliver]\nTo: ${cleanTo}\nSubject: ${subject}\n${body}\n`
    );
    return EmailLog.create({
      to: cleanTo,
      subject,
      body,
      status: 'logged',
      salonId,
      error: 'SMTP credentials not configured — use 1-tap Email/WhatsApp button in Emails tab.',
    });
  }
  try {
    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER || process.env.GMAIL_USER,
      to: cleanTo,
      subject,
      text: body,
    });
    console.log(`📧 Email delivered to ${cleanTo}: ${subject}`);
    return EmailLog.create({ to: cleanTo, subject, body, status: 'sent', salonId });
  } catch (err) {
    console.error(`📧 Email error for ${cleanTo}:`, err.message);
    return EmailLog.create({ to: cleanTo, subject, body, status: 'logged', salonId, error: err.message });
  }
}
