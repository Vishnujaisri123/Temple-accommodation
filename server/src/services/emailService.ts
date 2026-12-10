const resolveFrontendBase = () =>
  (process.env.FRONTEND_URL || process.env.SITE_URL || 'http://localhost:5173').replace(/\/+$/, '');

const maskEmail = (email: string): string => {
  const [user, domain] = email.split('@');
  if (!domain) return '***';
  const maskedUser = user.length <= 2 ? `${user[0]}*` : `${user[0]}***${user[user.length - 1]}`;
  return `${maskedUser}@${domain}`;
};

type EmailEvent = {
  kind: 'VERIFICATION' | 'PASSWORD_RESET' | 'SECURITY_ALERT';
  to: string;
  subject: string;
  actionUrl?: string;
};

let testEmailObserver: ((evt: EmailEvent) => void) | null = null;

async function deliverViaConfiguredProvider(payload: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<boolean> {
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const fromAddress =
    (process.env.EMAIL_FROM || '').trim() ||
    'Venkata Durga Rooms <no-reply@temple-accommodation.vercel.app>';

  if (resendKey) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [payload.to],
          subject: payload.subject,
          html: payload.html,
          text: payload.text
        })
      });
      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        console.error(`[EMAIL SERVICE] Resend delivery failed (${resp.status}): ${errText.slice(0, 200)}`);
        return false;
      }
      return true;
    } catch (err: any) {
      console.error(`[EMAIL SERVICE] Resend network error: ${err?.message || 'unknown error'}`);
      return false;
    }
  }

  return false;
}

export class EmailService {
  static setTestObserver(observer: ((evt: EmailEvent) => void) | null): void {
    testEmailObserver = observer;
  }

  static hasProductionEmailProvider(): boolean {
    return Boolean((process.env.RESEND_API_KEY || '').trim());
  }

  /**
   * Sends an email verification link with a secure, expiring token (24h).
   */
  static async sendEmailVerification(email: string, token: string): Promise<boolean> {
    const verificationUrl = `${resolveFrontendBase()}/verify-email?token=${encodeURIComponent(token)}`;
    const masked = maskEmail(email);

    if (testEmailObserver) {
      testEmailObserver({
        kind: 'VERIFICATION',
        to: email,
        subject: 'Verify your VDR Owner Email',
        actionUrl: verificationUrl
      });
    }

    const delivered = await deliverViaConfiguredProvider({
      to: email,
      subject: 'VDR Owner Portal — Verify Recovery Email',
      text: `Namaste, verify your Venkata Durga Rooms owner recovery email within 24 hours: ${verificationUrl}`,
      html: `<p>Namaste,</p><p>Please verify your Venkata Durga Rooms (VDR) owner recovery email within 24 hours:</p><p><a href="${verificationUrl}">Verify Recovery Email</a></p>`
    });

    const shouldLogLocalLink =
      process.env.NODE_ENV === 'development' &&
      !process.env.RENDER &&
      !EmailService.hasProductionEmailProvider();

    console.log(`\n======================================================`);
    console.log(`📧 [EMAIL SERVICE] Email Verification ${delivered ? 'Sent' : 'Logged'}`);
    console.log(`Recipient: ${masked}`);
    console.log(`Expires: In 24 hours`);
    if (shouldLogLocalLink) {
      console.log(`Verification URL (local dev only): ${verificationUrl}`);
    }
    console.log(`======================================================\n`);

    return true;
  }

  /**
   * Sends a password reset link with a secure, single-use, 15-minute expiring token.
   */
  static async sendPasswordResetEmail(email: string, token: string): Promise<boolean> {
    const resetUrl = `${resolveFrontendBase()}/reset-password?token=${encodeURIComponent(token)}`;
    const masked = maskEmail(email);

    if (testEmailObserver) {
      testEmailObserver({
        kind: 'PASSWORD_RESET',
        to: email,
        subject: 'VDR Owner Password Reset',
        actionUrl: resetUrl
      });
    }

    const delivered = await deliverViaConfiguredProvider({
      to: email,
      subject: 'VDR Owner Portal — Password Reset Link (Valid 15 Minutes)',
      text: `Namaste, use this single-use link (valid for 15 minutes) to set a new VDR owner password: ${resetUrl}`,
      html: `<p>Namaste,</p><p>A password reset was requested for your Venkata Durga Rooms (VDR) owner portal. This single-use link expires in <strong>15 minutes</strong>:</p><p><a href="${resetUrl}">Reset Owner Password</a></p><p>If you did not request this reset, ignore this email.</p>`
    });

    const shouldLogLocalResetLink =
      process.env.NODE_ENV === 'development' &&
      !process.env.RENDER &&
      !EmailService.hasProductionEmailProvider();

    console.log(`\n======================================================`);
    console.log(`🔐 [EMAIL SERVICE] Password Reset Request (${delivered ? 'Delivered' : 'No SMTP/Resend key configured'})`);
    console.log(`Recipient: ${masked}`);
    console.log(`Expires: In 15 minutes (Strict Single-Use)`);
    if (shouldLogLocalResetLink) {
      console.log(`Reset URL (local dev only): ${resetUrl}`);
    }
    console.log(`======================================================\n`);

    return true;
  }

  /**
   * Sends a security alert notification (e.g. password changed or account lockout triggered).
   */
  static async sendSecurityAlert(email: string, subject: string, message: string): Promise<boolean> {
    const masked = maskEmail(email);
    if (testEmailObserver) {
      testEmailObserver({
        kind: 'SECURITY_ALERT',
        to: email,
        subject
      });
    }
    await deliverViaConfiguredProvider({
      to: email,
      subject: `[VDR Security] ${subject}`,
      text: message,
      html: `<p><strong>${subject}</strong></p><p>${message}</p>`
    });
    console.log(`\n🚨 [SECURITY ALERT] ${subject} -> Sent to: ${masked} | Message: ${message}\n`);
    return true;
  }
}
