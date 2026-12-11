import nodemailer from 'nodemailer';

import type { Transporter } from 'nodemailer';
import type { MailConfig } from '../../config/mail-env.js';

import { MailDeliveryError } from './mailer.js';
import type { Mailer, MailMessage } from './mailer.js';

export class SmtpMailer implements Mailer {
  private readonly transporter: Transporter;

  constructor(private readonly config: MailConfig) {
    this.transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      requireTLS: config.requireTLS,

      auth: {
        user: config.user,
        pass: config.password,
      },

      tls: {
        rejectUnauthorized: true,
        minVersion: 'TLSv1.2',
      },

      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 30_000,

      logger: false,
      debug: false,

      disableFileAccess: true,
      disableUrlAccess: true,
    });
  }

  async send(message: MailMessage): Promise<void> {
    try {
      const result = await this.transporter.sendMail({
        from: this.config.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });

      if (
        !Array.isArray(result.accepted) ||
        result.accepted.length !== 1 ||
        !Array.isArray(result.rejected) ||
        result.rejected.length !== 0
      ) {
        throw new MailDeliveryError();
      }
    } catch {
      throw new MailDeliveryError();
    }
  }

  async verify(): Promise<void> {
    try {
      await this.transporter.verify();
    } catch {
      throw new MailDeliveryError();
    }
  }

  close(): void {
    this.transporter.close();
  }
}
