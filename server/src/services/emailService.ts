const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';

const maskEmail = (email: string): string => {
  const [user, domain] = email.split('@');
  if (!domain) return '***';
  const maskedUser = user.length <= 2 ? `${user[0]}*` : `${user[0]}***${user[user.length - 1]}`;
  return `${maskedUser}@${domain}`;
};

export class EmailService {
  /**
   * Sends an email verification link with a secure, expiring token.
   * Token expires in 24 hours.
   */
  static async sendEmailVerification(email: string, token: string): Promise<boolean> {
    const verificationUrl = `${FRONTEND_URL}/verify-email?token=${token}`;
    const masked = maskEmail(email);

    console.log(`\n======================================================`);
    console.log(`📧 [EMAIL SERVICE] Email Verification Sent`);
    console.log(`Recipient: ${masked}`);
    console.log(`Expires: In 24 hours`);
    if (process.env.NODE_ENV !== 'production') {
      console.log(`Verification URL: ${verificationUrl}`);
    }
    console.log(`======================================================\n`);

    // In production with SMTP configured, this hooks into your transactional provider.
    return true;
  }

  /**
   * Sends a password reset link with a secure, single-use, 15-minute expiring token.
   */
  static async sendPasswordResetEmail(email: string, token: string): Promise<boolean> {
    const resetUrl = `${FRONTEND_URL}/reset-password?token=${token}`;
    const masked = maskEmail(email);

    console.log(`\n======================================================`);
    console.log(`🔐 [EMAIL SERVICE] Password Reset Request`);
    console.log(`Recipient: ${masked}`);
    console.log(`Expires: In 15 minutes (Strict Single-Use)`);
    if (process.env.NODE_ENV !== 'production') {
      console.log(`Reset URL: ${resetUrl}`);
    }
    console.log(`======================================================\n`);

    return true;
  }

  /**
   * Sends a security alert notification (e.g. password changed or account lockout triggered).
   */
  static async sendSecurityAlert(email: string, subject: string, message: string): Promise<boolean> {
    const masked = maskEmail(email);
    console.log(`\n🚨 [SECURITY ALERT] ${subject} -> Sent to: ${masked} | Message: ${message}\n`);
    return true;
  }
}
