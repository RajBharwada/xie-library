import { EmailSchema, OtpCodeSchema } from '@xie-library/shared';

import { AUTH_CONFIG } from '../../../auth/constants.js';

import type { MailMessage } from '../mailer.js';

export function createOtpEmail(email: string, code: string): MailMessage {
  const recipient = EmailSchema.parse(email);
  const verificationCode = OtpCodeSchema.parse(code);

  const expiryMinutes = AUTH_CONFIG.OTP.TTL_MS / 60_000;

  const subject = 'XIE Library - Sign-in verification code';

  const text = [
    'XIE Library Attendance System',
    '',
    'Verify your identity',
    '',
    'A sign-in verification code was requested for your account.',
    '',
    `Your verification code is: ${verificationCode}`,
    '',
    `This code expires in ${expiryMinutes} minutes.`,
    '',
    'Enter this code on the sign-in page to continue.',
    '',
    'Never share this verification code with anyone.',
    '',
    'If you did not request this code, you can ignore this email.',
    '',
    'This is an automated message. Please do not reply.',
  ].join('\n');

  const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>XIE Library Verification</title>
</head>
<body style="margin:0;padding:24px;background:#f1f5f9;font-family:Arial,sans-serif;color:#334155;">
  <div style="max-width:560px;margin:auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">

    <div style="background:#172c49;color:#ffffff;padding:24px;">
      <h1 style="margin:0;font-size:24px;">XIE Library</h1>
      <p style="margin:8px 0 0;color:#cbd5e1;font-size:14px;">
        Attendance Management System
      </p>
    </div>

    <div style="padding:28px;">
      <h2 style="margin-top:0;color:#172c49;font-size:22px;">
        Verify your identity
      </h2>

      <p style="line-height:1.6;">
        A sign-in verification code was requested for your account.
      </p>

      <div style="background:#f1f5f9;padding:24px;text-align:center;border-radius:8px;margin:24px 0;">
        <p style="margin:0;color:#64748b;font-size:14px;">
          Your verification code
        </p>

        <p style="margin:16px 0;font-size:32px;font-weight:bold;letter-spacing:8px;color:#172c49;">
          ${verificationCode}
        </p>

        <p style="margin:0;color:#64748b;font-size:14px;">
          Expires in ${expiryMinutes} minutes
        </p>
      </div>

      <p style="line-height:1.6;">
        Enter this code on the sign-in page to continue.
      </p>

      <div style="border:1px solid #e2e8f0;border-radius:8px;padding:16px;margin-top:24px;">
        <strong>Security notice</strong>
        <p style="line-height:1.6;margin-bottom:0;font-size:14px;">
          Never share this verification code with anyone.
          If you did not request this code, you can ignore this email.
        </p>
      </div>

      <hr style="border:0;border-top:1px solid #e2e8f0;margin:28px 0;">

      <p style="font-size:12px;color:#64748b;line-height:1.6;">
        This is an automated message from the XIE Library
        Attendance System. Please do not reply.
      </p>
    </div>
  </div>
</body>
</html>
  `.trim();

  return {
    to: recipient,
    subject,
    text,
    html,
  };
}
