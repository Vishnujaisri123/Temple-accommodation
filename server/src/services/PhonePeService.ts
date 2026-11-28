import crypto from 'crypto';
import { IBooking } from '../models/Booking';

export interface PhonePeOrderResponse {
  success: boolean;
  redirectUrl?: string;
  merchantTransactionId: string;
  amountInPaise: number;
  message?: string;
}

export interface PhonePeStatusResponse {
  success: boolean;
  code: string;
  message?: string;
  amount?: number; // in paise
  transactionId?: string;
  merchantId?: string;
  merchantTransactionId?: string;
  data?: any;
}

export interface PhonePeMockHandler {
  onPay?: (payload: any) => Promise<{ success: boolean; redirectUrl?: string; message?: string }>;
  onStatus?: (merchantTransactionId: string) => Promise<PhonePeStatusResponse>;
}

// Official allowed domains for PhonePe checkout redirection
const ALLOWED_PHONEPE_DOMAINS = [
  'mercury.phonepe.com',
  'mercury-uat.phonepe.com',
  'api.phonepe.com',
  'api-preprod.phonepe.com',
  'phonepe.com'
];

export class PhonePeService {
  private static mockHandler: PhonePeMockHandler | null = null;

  /**
   * Set or reset mock client for automated security tests
   */
  public static setMockHandler(handler: PhonePeMockHandler | null) {
    this.mockHandler = handler;
  }

  /**
   * Resolve credentials strictly from backend server environment variables.
   * Customer requests can never override or provide merchant credentials.
   */
  public static getCredentials() {
    const merchantId = process.env.PHONEPE_MERCHANT_ID || 'PGTESTPAYUAT';
    const saltKey =
      process.env.PHONEPE_SALT_KEY ||
      (process.env.NODE_ENV === 'production' ? '' : '099eb0cd-02cf-4e2a-8aca-3e6c6aff0399');
    const saltIndex = process.env.PHONEPE_SALT_INDEX || '1';
    const env = process.env.PHONEPE_ENV === 'PROD' ? 'PROD' : 'UAT';
    const hostUrl =
      env === 'PROD'
        ? 'https://api.phonepe.com/apis/hermes'
        : 'https://api-preprod.phonepe.com/apis/pg-sandbox';

    return { merchantId, saltKey, saltIndex, env, hostUrl };
  }

  /**
   * Validate that a checkout URL returned by PhonePe points to an authentic,
   * official PhonePe domain, preventing redirection attacks.
   */
  public static isValidCheckoutUrl(urlString: string): boolean {
    try {
      const parsed = new URL(urlString);
      
      // In automated test mode with mock URLs, permit localhost test endpoints
      if (process.env.NODE_ENV === 'test' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
        return true;
      }

      // Must strictly use HTTPS
      if (parsed.protocol !== 'https:') {
        return false;
      }

      const hostname = parsed.hostname.toLowerCase();
      return (
        ALLOWED_PHONEPE_DOMAINS.includes(hostname) ||
        hostname.endsWith('.phonepe.com')
      );
    } catch {
      return false;
    }
  }

  /**
   * Initiates a payment order with PhonePe
   */
  public static async createPaymentOrder(options: {
    booking: IBooking;
    redirectUrl: string;
    callbackUrl: string;
    mobileNumber?: string;
  }): Promise<PhonePeOrderResponse> {
    const { booking, redirectUrl, callbackUrl, mobileNumber } = options;
    const { merchantId, saltKey, saltIndex, hostUrl } = this.getCredentials();

    if (!saltKey) {
      throw new Error('PhonePe configuration error: PHONEPE_SALT_KEY is missing from server environment.');
    }

    // Amount strictly calculated on server from trusted booking database record (in paise)
    const amountInPaise = Math.round(booking.totalAmount * 100);
    if (isNaN(amountInPaise) || amountInPaise <= 0) {
      throw new Error('Invalid payable amount calculated for booking.');
    }

    // Generate unique merchantTransactionId with cryptographic randomness
    // e.g. VAD-2026-00001_a1b2c3d4
    const uniqueSuffix = crypto.randomBytes(4).toString('hex');
    const merchantTransactionId = `${booking.bookingId}_${uniqueSuffix}`;

    const payload = {
      merchantId,
      merchantTransactionId,
      merchantUserId: mobileNumber || booking.phone,
      amount: amountInPaise,
      redirectUrl,
      redirectMode: 'REDIRECT',
      callbackUrl,
      mobileNumber: mobileNumber || booking.phone,
      paymentInstrument: {
        type: 'PAY_PAGE'
      }
    };

    // If mock handler is active in tests, use it
    if (this.mockHandler?.onPay) {
      const mockResult = await this.mockHandler.onPay(payload);
      if (!mockResult.success || !mockResult.redirectUrl) {
        return {
          success: false,
          merchantTransactionId,
          amountInPaise,
          message: mockResult.message || 'Payment initiation failed via test provider.'
        };
      }

      if (!this.isValidCheckoutUrl(mockResult.redirectUrl)) {
        throw new Error(`Untrusted payment checkout URL rejected: ${mockResult.redirectUrl}`);
      }

      return {
        success: true,
        redirectUrl: mockResult.redirectUrl,
        merchantTransactionId,
        amountInPaise
      };
    }

    const base64Payload = Buffer.from(JSON.stringify(payload)).toString('base64');
    const stringToHash = base64Payload + '/pg/v1/pay' + saltKey;
    const sha256 = crypto.createHash('sha256').update(stringToHash).digest('hex');
    const checksum = `${sha256}###${saltIndex}`;

    const response = await fetch(`${hostUrl}/pg/v1/pay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-VERIFY': checksum,
        'X-MERCHANT-ID': merchantId
      },
      body: JSON.stringify({ request: base64Payload })
    });

    const data: any = await response.json();

    if (data.success && data.data?.instrumentResponse?.redirectInfo?.url) {
      const checkoutUrl = data.data.instrumentResponse.redirectInfo.url;
      
      // Strict URL Domain Validation
      if (!this.isValidCheckoutUrl(checkoutUrl)) {
        throw new Error(`Security Exception: Upstream payment URL does not match official PhonePe domains: ${checkoutUrl}`);
      }

      return {
        success: true,
        redirectUrl: checkoutUrl,
        merchantTransactionId,
        amountInPaise
      };
    }

    return {
      success: false,
      merchantTransactionId,
      amountInPaise,
      message: data.message || 'Payment initiation rejected by PhonePe.'
    };
  }

  /**
   * Authenticate PhonePe Webhook Callback Signature
   * Signature Header: X-VERIFY: SHA256(response + saltKey) + "###" + saltIndex
   */
  public static verifyWebhookSignature(responseBodyBase64: string, xVerifyHeader?: string): boolean {
    if (!responseBodyBase64 || !xVerifyHeader || typeof xVerifyHeader !== 'string') {
      return false;
    }

    const { saltKey, saltIndex } = this.getCredentials();
    if (!saltKey) return false;

    const parts = xVerifyHeader.split('###');
    if (parts.length !== 2) return false;

    const [receivedHash, receivedIndex] = parts;
    if (receivedIndex !== saltIndex) return false;

    // Calculate expected SHA-256 hash
    const stringToHash = responseBodyBase64 + saltKey;
    const expectedHash = crypto.createHash('sha256').update(stringToHash).digest('hex');

    // Constant-time comparison to prevent timing side-channel attacks
    try {
      const receivedBuf = Buffer.from(receivedHash, 'utf-8');
      const expectedBuf = Buffer.from(expectedHash, 'utf-8');

      if (receivedBuf.length !== expectedBuf.length) {
        return false;
      }

      return crypto.timingSafeEqual(receivedBuf, expectedBuf);
    } catch {
      return false;
    }
  }

  /**
   * Double-Verification: Server-to-Server PhonePe Order Status API
   * Endpoint: GET /pg/v1/status/{merchantId}/{merchantTransactionId}
   * Header: X-VERIFY: SHA256("/pg/v1/status/" + merchantId + "/" + merchantTransactionId + saltKey) + "###" + saltIndex
   */
  public static async verifyOrderStatus(merchantTransactionId: string): Promise<PhonePeStatusResponse> {
    const { merchantId, saltKey, saltIndex, hostUrl } = this.getCredentials();

    if (!saltKey) {
      throw new Error('PhonePe configuration error: salt key missing.');
    }

    if (this.mockHandler?.onStatus) {
      return await this.mockHandler.onStatus(merchantTransactionId);
    }

    const path = `/pg/v1/status/${merchantId}/${merchantTransactionId}`;
    const stringToHash = path + saltKey;
    const sha256 = crypto.createHash('sha256').update(stringToHash).digest('hex');
    const checksum = `${sha256}###${saltIndex}`;

    const response = await fetch(`${hostUrl}${path}`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'X-MERCHANT-ID': merchantId,
        'X-VERIFY': checksum
      }
    });

    const data: any = await response.json();

    if (data.success && data.code === 'PAYMENT_SUCCESS') {
      return {
        success: true,
        code: data.code,
        message: data.message,
        amount: data.data?.amount,
        transactionId: data.data?.transactionId,
        merchantId: data.data?.merchantId,
        merchantTransactionId: data.data?.merchantTransactionId,
        data: data.data
      };
    }

    return {
      success: false,
      code: data.code || 'PAYMENT_FAILED',
      message: data.message || 'Payment not verified by PhonePe status API.',
      amount: data.data?.amount,
      transactionId: data.data?.transactionId,
      data: data.data
    };
  }
}
