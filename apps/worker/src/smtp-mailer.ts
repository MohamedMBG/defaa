import type { RuntimeEnv, SmtpConfig } from "@defaa/config";
import nodemailer, { type Transporter } from "nodemailer";

export interface DeadlineReminderMail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface DeadlineReminderMailer {
  send(mail: DeadlineReminderMail): Promise<void>;
}

export class SmtpDeadlineReminderMailer implements DeadlineReminderMailer {
  private readonly transporter: Transporter;

  constructor(
    config: Extract<SmtpConfig, { enabled: true }>,
    private readonly from: string = config.from,
  ) {
    this.transporter = nodemailer.createTransport(config.url);
  }

  async send(mail: DeadlineReminderMail): Promise<void> {
    await this.transporter.sendMail({
      from: this.from,
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
    });
  }
}

export function smtpReady(env: RuntimeEnv): boolean {
  if (!env.DEADLINE_REMINDERS_ENABLED) return true;
  return Boolean(env.DATABASE_URL && (env.SMTP_URL ?? env.MAILPIT_SMTP_URL) && env.SMTP_FROM);
}
