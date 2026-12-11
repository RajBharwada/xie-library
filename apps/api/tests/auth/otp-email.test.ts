import { describe, expect, it } from 'vitest';

import { AUTH_CONFIG } from '../../src/auth/constants.js';

import { createOtpEmail } from '../../src/lib/mail/templates/otp-email.js';

const EMAIL = 'faculty-test@xavier.ac.in';
const CODE = '048291';

describe('createOtpEmail', () => {
  it('uses the correct recipient', () => {
    expect(createOtpEmail(EMAIL, CODE).to).toBe(EMAIL);
  });

  it('normalizes the recipient email', () => {
    const message = createOtpEmail(' FACULTY-TEST@XAVIER.AC.IN ', CODE);

    expect(message.to).toBe(EMAIL);
  });

  it('contains the application name in the subject', () => {
    expect(createOtpEmail(EMAIL, CODE).subject).toContain('XIE Library');
  });

  it('does not expose the OTP in the subject', () => {
    expect(createOtpEmail(EMAIL, CODE).subject).not.toContain(CODE);
  });

  it('includes the OTP in the plain-text body', () => {
    expect(createOtpEmail(EMAIL, CODE).text).toContain(CODE);
  });

  it('includes the OTP in the HTML body', () => {
    expect(createOtpEmail(EMAIL, CODE).html).toContain(CODE);
  });

  it('preserves leading zeroes in verification codes', () => {
    const message = createOtpEmail(EMAIL, '000123');

    expect(message.text).toContain('000123');
    expect(message.html).toContain('000123');
  });

  it('uses the configured OTP expiration period', () => {
    const minutes = AUTH_CONFIG.OTP.TTL_MS / 60_000;

    const message = createOtpEmail(EMAIL, CODE);

    expect(message.text).toContain(`${minutes} minutes`);
    expect(message.html).toContain(`${minutes} minutes`);
  });

  it('includes a security warning in both email formats', () => {
    const message = createOtpEmail(EMAIL, CODE);

    expect(message.text).toContain('Never share');
    expect(message.html).toContain('Never share');
  });

  it('provides instructions for unsolicited OTP requests', () => {
    const message = createOtpEmail(EMAIL, CODE);

    expect(message.text).toContain('If you did not request this code');

    expect(message.html).toContain('If you did not request this code');
  });

  it('does not contain external resources or scripts', () => {
    const message = createOtpEmail(EMAIL, CODE);

    expect(message.html).not.toMatch(/<script|<iframe|<img|<link|https?:\/\//i);
  });

  it.each(['', 'invalid-email', 'faculty@', 'test@example.com\nBcc: other@example.com'])(
    'rejects invalid recipient %#',
    (email) => {
      expect(() => createOtpEmail(email, CODE)).toThrow();
    },
  );

  it.each(['', '12345', '1234567', 'abcdef', '12 345', '<script>alert(1)</script>', '12345\n'])(
    'rejects invalid verification code %#',
    (code) => {
      expect(() => createOtpEmail(EMAIL, code)).toThrow();
    },
  );
});
