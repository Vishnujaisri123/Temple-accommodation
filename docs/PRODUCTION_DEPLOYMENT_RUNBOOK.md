# Production Deployment & Operations Runbook — Vadapalli Sanctuary

This document defines environment separation, Razorpay Test-to-Live activation gates, database index migrations, MFA onboarding, backup/restore procedures, alerting, and rollback steps.

> **Important Security Notice**: Keep Razorpay in **Test Mode** (`RAZORPAY_MODE=TEST` and `RAZORPAY_LIVE_ENABLED=false`) until the owner explicitly completes test-checkout sign-off and authorizes live activation.

---

## 1. Environment Separation (Local / Preview / Production)

Never share databases, JWT secrets, or payment credentials between Preview/Staging and Production deployments.

| Environment | `APP_ENV` / `NODE_ENV` | Database | Razorpay Keys | Indexing (`robots.txt` / headers) |
| :--- | :--- | :--- | :--- | :--- |
| **Local Dev** | `development` | Local Docker / Local Atlas Dev DB | Test Keys (`RAZORPAY_MODE=TEST`, `RAZORPAY_LIVE_ENABLED=false`) | N/A |
| **Vercel Preview** | `preview` (`VERCEL_ENV=preview`) | Isolated Staging DB (`vadapalli_staging`) | Test Keys (`RAZORPAY_MODE=TEST`, `RAZORPAY_LIVE_ENABLED=false`) | `Disallow: /` & `noindex, nofollow` |
| **Production** | `production` (`APP_ENV=production`) | Dedicated Production Atlas Cluster (Replica Set enabled for ACID transactions) | Explicitly configured keys (`TEST` until go-live signoff) | `index, follow` on `/`, `/rooms*`, `/contact`; `noindex` on `/book*`, `/status`, `/payment*`, `/admin` |

Backend validation (`server/src/middleware/envValidator.ts`) refuses startup or payment activation if:
- `APP_ENV=preview` receives a production database URI or live Razorpay keys.
- `APP_ENV=production` receives `staging`/`preview`/`sandbox` DB URIs.
- Live Razorpay charges are attempted without both `RAZORPAY_MODE=LIVE` and `RAZORPAY_LIVE_ENABLED=true`.

---

## 2. Environment Variable Inventory

### Backend (`server` / Render Service)
- `NODE_ENV`: `production`
- `APP_ENV`: `preview` | `production`
- `MONGO_URI`: MongoDB Atlas Replica Set connection string (required for `mongoose.startSession()` transactions)
- `JWT_SECRET`: Minimum 32-byte high-entropy secret (distinct per environment)
- `BOOKING_TOKEN_SECRET`: Dedicated HMAC secret for `VAD-...` guest access tokens
- `FRONTEND_URL`: Canonical origin (e.g. `https://temple-accommodation.vercel.app`)
- `ALLOWED_ORIGINS`: Comma-separated allowed CORS origins
- `RAZORPAY_MODE`: `TEST` (default) or `LIVE`
- `RAZORPAY_LIVE_ENABLED`: `false` (default) or `true` (explicit go-live toggle)
- `RAZORPAY_KEY_ID`: Public Key ID (`rzp_test_...` for Test Mode)
- `RAZORPAY_KEY_SECRET`: **Server-only** Key Secret (never prefixed with `VITE_`)
- `RAZORPAY_WEBHOOK_SECRET`: **Server-only** Webhook signing secret
- `OWNER_MFA_ISSUER`: `Vadapalli Sanctuary`
- `PROPERTY_MAP_URL`: Exact Google Maps pin URL once finalized by the owner
- `OWNER_BOOTSTRAP_PASSWORD`: Used only for initial owner seeding if no Owner record exists

### Frontend (`apps/web` / Vercel Project)
- `VITE_API_URL`: Backend API origin ending in `/api`
- `VITE_SITE_URL`: Canonical public site URL (`https://temple-accommodation.vercel.app` or custom domain)
- `VITE_PROPERTY_MAP_URL`: Exact Google Maps pin URL
- `VITE_NOINDEX`: `true` for preview/staging environments, `false` for production

---

## 3. MongoDB Replica Set & Index Migrations

Atomic inventory holds (`BookingService.createBookingHold`) use MongoDB multi-document transactions (`mongoose.startSession()`) paired with `lockVersion` optimistic/write-locking on `Accommodation` and `Bed`.

Run index synchronization before deploying a release with schema changes:

```bash
cd server
npx tsx src/scripts/migrateIndexes.ts
```

Critical collections & indexes created:
- `bookings`: unique `bookingId`, `razorpayOrderId`, `holdExpiresAt`, `{ checkInDate, checkOutDate, bookingStatus }`
- `webhookevents`: unique `{ provider, eventId }` (for webhook replay deduplication)
- `counters`: `_id` sequence documents for concurrent `VAD-YYYY-NNNNN` generation
- `accommodations` & `beds`: `lockVersion` concurrency field

---

## 4. Razorpay Webhook & Checkout Verification Setup

1. **Server Webhook Endpoint**:
   `POST https://<api-domain>/api/payments/razorpay/webhook`
2. **Webhook Events to Subscribe in Razorpay Dashboard**:
   - `payment.captured`
   - `order.paid`
   - `payment.failed`
3. **Raw Body Signature Verification**:
   `app.ts` preserves raw UTF-8/Buffer request body (`req.rawBody`) prior to JSON parsing specifically so `RazorpayService.verifyWebhookSignature` checks `X-Razorpay-Signature` against exact raw payload bytes using `crypto.timingSafeEqual`.
4. **Checkout Settlement Lifecycle**:
   - Creating a booking locks an atomic **15-minute inventory hold** (`PENDING_PAYMENT`, `holdExpiresAt`).
   - Verified checkout (`payment.captured` or `/verify`) moves `paymentStatus` -> `VERIFIED` and `bookingStatus` -> `CONFIRMATION_PENDING` (`"Paid — awaiting owner confirmation"`).
   - Late payments arriving after the 15-minute hold expired or after the unit was reassigned enter `bookingStatus = RECONCILIATION_REQUIRED` (`reconciliationStatus = NEEDS_RECONCILIATION`) without double-booking.

---

## 5. Owner Two-Factor Authentication (TOTP MFA)

1. Log in as Owner -> open **Dashboard -> Settings**.
2. Click **Enable TOTP Authenticator MFA**.
3. Scan/import the `otpauth://` URI or manual Base32 secret in Google Authenticator / 1Password, save the backup codes offline, and confirm with a live 6-digit code.
4. Once enabled, `/api/admin/login` issues a short-lived `mfaChallengeToken` requiring `/api/admin/login/mfa` verification before issuing an HttpOnly session cookie / JWT.

---

## 6. Monitoring, Alerting & PII Redaction

- **Security Logs**: `server/src/middleware/securityLogger.ts` redacts phone numbers, emails, JWT tokens, cookies, and all Razorpay/PhonePe secret fields (`razorpay_signature`, `key_secret`, etc.).
- **Health Endpoint**: Monitor `GET /api/health` (expected HTTP `200`, DB connected state) via UptimeRobot or Render health checks.
- **High-Priority Alerts to Monitor**:
  - `RECONCILIATION_REQUIRED` audit entries (late payment after hold expiry)
  - Razorpay webhook signature verification failures
  - Admin login lockouts / failed MFA attempts
  - 5xx error rate spikes or MongoDB transaction failures

---

## 7. Backup, Restore & Rollback Procedures

### MongoDB Backup & Restore (Atlas M10+ or `mongodump`)
- Automated continuous / daily snapshots enabled in MongoDB Atlas.
- Manual snapshot before schema changes:
  ```bash
  mongodump --uri="$MONGO_URI" --archive=backup-$(date +%Y%m%d-%H%M).gz --gzip
  ```
- Point-in-time / archive restore into staging first to validate:
  ```bash
  mongorestore --uri="$STAGING_MONGO_URI" --archive=backup-YYYYMMDD-HHMM.gz --gzip --drop
  ```

### Application Rollback
1. **Frontend (Vercel)**: In Vercel Deployments dashboard, click **Instant Rollback** on the previous healthy Production deployment.
2. **Backend (Render)**: Trigger **Rollback to Previous Commit** in Render Service Events, or immediately set `RAZORPAY_LIVE_ENABLED=false` and `RAZORPAY_MODE=TEST` in environment variables to halt live charges if a payment incident occurs.
