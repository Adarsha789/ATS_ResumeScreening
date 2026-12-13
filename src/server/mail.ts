/** Outgoing email over SMTP; without SMTP_HOST, messages are printed to the log (development). */
import nodemailer from "nodemailer";

import { config } from "@/lib/config";

export interface Mail { to: string; subject: string; text: string }

const sent: Mail[] = [];
/** Messages sent in this process while NODE_ENV is "test". */
export const outbox = sent;

export async function sendMail(mail: Mail) {
  if (process.env.NODE_ENV === "test") {
    sent.push(mail);
    return;
  }
  if (!config.smtpHost) {
    console.info(`--- email to ${mail.to}: ${mail.subject}\n${mail.text}\n---`);
    return;
  }
  const transport = nodemailer.createTransport({ host: config.smtpHost, port: config.smtpPort,
    secure: config.smtpPort === 465, requireTLS: config.smtpPort !== 465,
    auth: config.smtpUser ? { user: config.smtpUser, pass: config.smtpPassword } : undefined });
  await transport.sendMail({ from: config.defaultFromEmail, ...mail });
}
