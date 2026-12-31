import { EmailLog } from './models.js';

let cachedTransporter = null;

async function getTransporter() {
  if (cachedTransporter) return cachedTransporter;
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user || !pass) return null;

  try {
    const nodemailer = await import('nodemailer');
    cachedTransporter = nodemailer.default.createTransport({
      host,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: { user, pass },
    });
    return cachedTransporter;
  } catch {
    return null;
  }
}

export async function sendEmail({ to, subject, body, salonId = null }) {
  const transporter = await getTransporter();
  if (!transporter) {
    console.log(`📧 [EMAIL LOGGED - Configure SMTP_* in server/.env to deliver]\nTo: ${to}\nSubject: ${subject}\n${body}\n`);
    return EmailLog.create({ to, subject, body, status: 'logged', salonId });
  }
  try {
    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to,
      subject,
      text: body,
    });
    console.log(`📧 Email sent to ${to}: ${subject}`);
    return EmailLog.create({ to, subject, body, status: 'sent', salonId });
  } catch (err) {
    console.error(`📧 Email error for ${to}:`, err.message);
    return EmailLog.create({ to, subject, body, status: 'logged', salonId, error: err.message });
  }
}
