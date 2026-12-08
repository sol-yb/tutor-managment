import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { HttpError } from '../middleware/error.js';

export function isEmailConfigured() {
  const smtpPassword = env.SMTP_PASSWORD || env.SMTP_PASS;
  const credentialsArePaired = Boolean(env.SMTP_USER) === Boolean(smtpPassword);
  return Boolean(env.SMTP_HOST && env.SMTP_PORT && env.EMAIL_FROM && credentialsArePaired);
}

export async function sendEmail(to: string, subject: string, text: string) {
  if (!isEmailConfigured()) {
    throw new HttpError(503, 'Email delivery is not configured. Configure SMTP_HOST, SMTP_PORT, EMAIL_FROM, and matching SMTP credentials in the backend environment.');
  }
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE ?? env.SMTP_PORT === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD || env.SMTP_PASS } : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
  try {
    const result = await transport.sendMail({ from: env.EMAIL_FROM, to, subject, text });
    if (result.accepted.length === 0 || result.rejected.length > 0) {
      throw new HttpError(502, 'The email provider did not accept the verification email.');
    }
  } catch (error) {
    console.error('Email delivery failed', error);
    if (error instanceof HttpError) throw error;
    throw new HttpError(502, 'Email delivery failed. Check the backend SMTP configuration and try again.');
  } finally {
    transport.close();
  }
}
