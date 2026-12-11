import { beforeEach, describe, expect, it, vi } from 'vitest';

import { loadMailConfig } from '../../src/config/mail-env.js';
import { MailDeliveryError } from '../../src/lib/mail/mailer.js';
import { SmtpMailer } from '../../src/lib/mail/smtp-mailer.js';

const mocks = vi.hoisted(() => ({
  createTransport: vi.fn(),
  sendMail: vi.fn(),
  verify: vi.fn(),
  close: vi.fn(),
}));

vi.mock('nodemailer', () => ({
  default: {
    createTransport: mocks.createTransport,
  },
}));

const validEnv = {
  SMTP_HOST: 'smtp.example.com',
  SMTP_PORT: '587',
  SMTP_USER: 'test@example.com',
  SMTP_PASS: 'synthetic-test-password',
  MAIL_FROM: 'test@example.com',
};

const message = {
  to: 'faculty-test@xavier.ac.in',
  subject: 'Synthetic verification email',
  text: 'Synthetic email content',
  html: '<p>Synthetic email content</p>',
};

describe('SmtpMailer', () => {
  beforeEach(() => {
    vi.resetAllMocks();

    mocks.createTransport.mockReturnValue({
      sendMail: mocks.sendMail,
      verify: mocks.verify,
      close: mocks.close,
    });

    mocks.sendMail.mockResolvedValue({
      accepted: [message.to],
      rejected: [],
    });

    mocks.verify.mockResolvedValue(true);
  });

  it('configures SMTP authentication correctly', () => {
    new SmtpMailer(loadMailConfig(validEnv));

    expect(mocks.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp.example.com',
        port: 587,
        auth: {
          user: 'test@example.com',
          pass: 'synthetic-test-password',
        },
      }),
    );
  });

  it('requires STARTTLS on port 587', () => {
    new SmtpMailer(loadMailConfig(validEnv));

    expect(mocks.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        secure: false,
        requireTLS: true,
      }),
    );
  });

  it('uses implicit TLS on port 465', () => {
    new SmtpMailer(
      loadMailConfig({
        ...validEnv,
        SMTP_PORT: '465',
      }),
    );

    expect(mocks.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        secure: true,
        requireTLS: false,
      }),
    );
  });

  it('enforces certificate validation and TLS 1.2', () => {
    new SmtpMailer(loadMailConfig(validEnv));

    expect(mocks.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        tls: {
          rejectUnauthorized: true,
          minVersion: 'TLSv1.2',
        },
      }),
    );
  });

  it('configures bounded SMTP timeouts', () => {
    new SmtpMailer(loadMailConfig(validEnv));

    expect(mocks.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 30_000,
      }),
    );
  });

  it('disables SMTP debug logging', () => {
    new SmtpMailer(loadMailConfig(validEnv));

    expect(mocks.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        logger: false,
        debug: false,
      }),
    );
  });

  it('disables file and URL access', () => {
    new SmtpMailer(loadMailConfig(validEnv));

    expect(mocks.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        disableFileAccess: true,
        disableUrlAccess: true,
      }),
    );
  });

  it('submits a message with the configured sender', async () => {
    const mailer = new SmtpMailer(loadMailConfig(validEnv));

    await expect(mailer.send(message)).resolves.toBeUndefined();

    expect(mocks.sendMail).toHaveBeenCalledExactlyOnceWith({
      from: 'test@example.com',
      ...message,
    });
  });

  it.each([
    {
      accepted: [],
      rejected: [],
    },
    {
      accepted: [message.to, 'other@example.com'],
      rejected: [],
    },
    {
      accepted: [],
      rejected: [message.to],
    },
    {
      accepted: [message.to],
      rejected: ['other@example.com'],
    },
    {
      rejected: [],
    },
    {
      accepted: [message.to],
    },
    {},
    {
      accepted: message.to,
      rejected: [],
    },
  ])('rejects invalid SMTP submission result %#', async (result) => {
    mocks.sendMail.mockResolvedValue(result);

    const mailer = new SmtpMailer(loadMailConfig(validEnv));

    await expect(mailer.send(message)).rejects.toBeInstanceOf(MailDeliveryError);
  });

  it('sanitizes SMTP delivery exceptions', async () => {
    mocks.sendMail.mockRejectedValue(new Error('Synthetic sensitive SMTP provider details'));

    const mailer = new SmtpMailer(loadMailConfig(validEnv));

    await expect(mailer.send(message)).rejects.toThrow(/^Email delivery failed$/);
  });

  it('verifies the SMTP connection', async () => {
    const mailer = new SmtpMailer(loadMailConfig(validEnv));

    await expect(mailer.verify()).resolves.toBeUndefined();

    expect(mocks.verify).toHaveBeenCalledTimes(1);
  });

  it('sanitizes SMTP verification exceptions', async () => {
    mocks.verify.mockRejectedValue(new Error('Synthetic SMTP authentication failure'));

    const mailer = new SmtpMailer(loadMailConfig(validEnv));

    await expect(mailer.verify()).rejects.toThrow(/^Email delivery failed$/);
  });

  it('closes the SMTP transporter', () => {
    const mailer = new SmtpMailer(loadMailConfig(validEnv));

    mailer.close();

    expect(mocks.close).toHaveBeenCalledTimes(1);
  });
});
