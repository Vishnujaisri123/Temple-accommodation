# PhonePe Payment Gateway Security Hardening & Integration Guide

**Project:** Vadapalli Sri Venkateswara Swamy Accommodation (`D:\Vadapalli Accommodation`)  
**Scope:** Payment Gateway Security, Credential Protection, Webhook Authentication, Anti-Replay Defense, RBAC, and Audit Logging  
**Standards:** PhonePe PG v1 API Specifications, OWASP Top 10, PCI-DSS Level 1 Merchant Security Principles

---

## 1. Executive Summary & Architecture Overview

The Vadapalli Accommodation platform integrates **PhonePe Payment Gateway (Standard Pay Page API)** to accept online bookings from devotees. To protect customer funds and temple revenues against payment manipulation, forgery, and redirection attacks, the system enforces a zero-trust, server-authoritative payment lifecycle.

```mermaid
sequenceDiagram
    autonumber
    actor Devotee
    participant Web as React Frontend
    participant API as Node/Express Backend
    participant DB as MongoDB Cluster
    participant PhonePe as PhonePe Gateway

    Devotee->>Web: Select Room / Hall Bed & Submit Details
    Web->>API: POST /api/bookings (Create Reservation)
    API->>DB: Calculate Amount from DB, Reserve Inventory, Generate HMAC Token
    API-->>Web: bookingId + bookingAccessToken

    Devotee->>Web: Proceed to PhonePe Payment
    Web->>API: POST /api/payments/initiate (with X-Booking-Token)
    API->>DB: Check for Overlapping Confirmed Bookings
    API->>PhonePe: POST /pg/v1/pay (Signed with SHA256 + Salt Key)
    PhonePe-->>API: 200 OK + Official Checkout URL (mercury.phonepe.com)
    API->>API: Validate Checkout URL is *.phonepe.com
    API->>DB: Record unique merchantTransactionId in Booking & PaymentAuditLog
    API-->>Web: Checkout URL
    Web->>PhonePe: Redirect Devotee to PhonePe Pay Page

    Devotee->>PhonePe: Authorize Payment (UPI / Cards / NetBanking)
    
    par Async Webhook Callback
        PhonePe->>API: POST /api/payments/callback (Headers: X-VERIFY)
        API->>API: Verify X-VERIFY via constant-time SHA256 timingSafeEqual
        API->>PhonePe: GET /pg/v1/status/{merchantId}/{merchantTransactionId}
        PhonePe-->>API: Status API Response (Exact Amount & Code)
        API->>API: Verify Exact Amount (Paise) & Replay Defense
        API->>DB: Atomically Confirm Booking, Record Immutable Audit Log
        API-->>PhonePe: 200 OK (Acknowledge)
    and Customer Return Flow
        PhonePe-->>Web: Redirect to /payment/status?id=VAD-...
        Web->>API: POST /api/payments/verify-status (with X-Booking-Token)
        API->>PhonePe: Proactively query Order Status API
        API-->>Web: Verified Booking Confirmation
    end
```

---

## 2. PhonePe Credential Security

### Server-Side Isolation
* All PhonePe credentials (`PHONEPE_MERCHANT_ID`, `PHONEPE_SALT_KEY`, `PHONEPE_SALT_INDEX`, `PHONEPE_ENV`) are loaded **strictly on the backend** through server environment variables or enterprise secret managers.
* React (`apps/web`) bundles, client environment files, and Vite outputs contain **zero** PhonePe secrets. Client-side requests cannot specify, override, or supply merchant credentials.
* All `.env` files are strictly excluded from source control in the root and workspace `.gitignore` files.

### Git History Audit
* An automated git log inspection (`git log -p -S "PHONEPE"`) was performed across all commits.
* No private production salt keys or live merchant credentials exist in the Git repository.
* The test ID `PGTESTPAYUAT` and public sandbox salt key `099eb0cd-02cf-4e2a-8aca-3e6c6aff0399` used in early integration commits are PhonePe's public UAT sandbox values. In production (`PHONEPE_ENV=PROD`), `envValidator.ts` strictly halts server startup if production keys are missing or defaulted to test values.

---

## 3. Step-by-Step Credential Rotation Instructions

When rotating PhonePe merchant credentials (e.g., quarterly security compliance, key compromise, or transitioning from UAT to Production):

### Step 1: Generate New Salt Key in PhonePe Merchant Portal
1. Log in to the [PhonePe Merchant Dashboard](https://business.phonepe.com/) using Two-Factor Authentication (2FA).
2. Navigate to **Developer Settings** > **API Keys**.
3. Generate a new Salt Key. PhonePe assigns a new **Salt Index** (e.g., Salt Index `2`).
4. Keep the previous Salt Key active during the transition window to prevent in-flight payment callback failures.

### Step 2: Update Server Secrets
Update your production secret store (AWS Secrets Manager, GCP Secret Manager, Azure Key Vault, or deployment environment variables):
```bash
PHONEPE_ENV=PROD
PHONEPE_MERCHANT_ID=M22..._YOUR_LIVE_ID
PHONEPE_SALT_KEY=your_new_secure_production_salt_key_here
PHONEPE_SALT_INDEX=2
```

### Step 3: Zero-Downtime Deployment
Deploy the updated environment configuration. The server automatically uses the new salt key and index for subsequent `/pg/v1/pay` requests and verifies callbacks matching `PHONEPE_SALT_INDEX=2`.

### Step 4: Deactivate Deprecated Salt Key
After all pending transactions from the previous index have cleared (typically 30 minutes), deactivate the old salt key in the PhonePe Merchant Dashboard.

---

## 4. Secure Payment Creation (`/api/payments/initiate`)

1. **Server-Calculated Amounts:** The payable amount is calculated exclusively on the backend from trusted database room and bed price records plus configured GST rates. The frontend cannot pass or modify amounts.
2. **Cryptographic Transaction IDs:** Each payment attempt generates a unique `merchantTransactionId` formatted as `${booking.bookingId}_${crypto.randomBytes(4).toString('hex')}`. Retrying a failed attempt generates a fresh transaction ID, preventing PhonePe `MERCHANT_TRANSACTION_ID_DUPLICATE` errors.
3. **Atomic Inventory Re-check:** Before contacting PhonePe, the backend executes an atomic database query to guarantee that no competing customer completed payment for the same accommodation or bed slot.
4. **Checkout URL Domain Whitelisting:** Any checkout URL returned by PhonePe's upstream API is validated against `ALLOWED_PHONEPE_DOMAINS` (`mercury.phonepe.com`, `mercury-uat.phonepe.com`, `*.phonepe.com`). URLs pointing to arbitrary, non-PhonePe domains are blocked immediately, preventing open redirection and phishing attacks.

---

## 5. Secure Payment Verification (`/api/payments/callback`)

### Webhook Authentication
* PhonePe delivers callbacks to `/api/payments/callback` with an `X-VERIFY` header:
  $$\text{X-VERIFY} = \text{SHA256}(\text{base64Response} + \text{saltKey}) + \text{"\#\#\#"} + \text{saltIndex}$$
* The server recomputes the expected hash and performs a **constant-time byte comparison** using `crypto.timingSafeEqual` to neutralize timing side-channel attacks.
* Callbacks with missing or mismatched signatures are rejected with **HTTP 401 Unauthorized**, recorded in `PaymentAuditLog`, and an immediate security alert is dispatched to the temple owner.

### Server-to-Server Double Verification
* The webhook payload is never trusted in isolation.
* The backend initiates an out-of-band server-to-server request to PhonePe's Order Status API:
  $$\text{GET } /pg/v1/status/\{\text{merchantId}\}/\{\text{merchantTransactionId}\}$$
* The response is verified for:
  1. `code === 'PAYMENT_SUCCESS'`
  2. `merchantId === process.env.PHONEPE_MERCHANT_ID`
  3. `merchantTransactionId === booking.merchantTransactionId`
  4. Exact amount in paise: $\text{amount} == \text{round}(\text{totalAmount} \times 100)$

### Anti-Replay & Idempotency Defense
* **Idempotent Acknowledgment:** If PhonePe retries a webhook for an already-confirmed booking with the matching transaction ID, the system records an idempotent audit entry and returns HTTP 200 OK without re-processing.
* **Cross-Booking Replay Rejection:** If an incoming transaction ID has already been consumed by a different booking, the request is flagged as a replay attack, blocked with HTTP 400, and alerted to the owner.

---

## 6. Payment Configuration Protection & Admin Hardening

1. **Role-Based Access Control (RBAC):**
   * The platform defines roles: `OWNER`, `ADMIN`, and `STAFF`.
   * Only accounts with `role === 'OWNER'` are permitted to modify property settings, room pricing, and UPI routing details (`PUT /api/admin/settings`).
   * Ordinary admin and staff accounts attempting to alter payment configuration are rejected with **HTTP 403 Forbidden**.
2. **Step-Up Password Verification:**
   * Modifying payment routing fields (`upiId`, `upiName`) requires the owner to supply their current password in `req.body.currentPassword`.
   * Requests lacking valid password verification fail step-up authentication and log an alert in `PaymentAuditLog`.
3. **Immutable Audit Logging:**
   * All payment attempts, webhook receipts, signature verification failures, amount mismatches, and configuration updates are written to the `PaymentAuditLog` collection.
   * `PaymentAuditLog` schema enforces immutability by intercepting and rejecting `updateOne`, `updateMany`, `findOneAndUpdate`, `deleteOne`, and `deleteMany` operations.

---

## 7. Remaining Risks & Manual Deployment Security Configurations

While the application code is fully hardened, the following infrastructure security controls must be configured by the deployment administrator:

| Security Domain | Operational Requirement | Recommended Configuration |
| :--- | :--- | :--- |
| **WAF / Webhook Filtering** | Restrict `/api/payments/callback` to PhonePe IP CIDR blocks | Configure Cloudflare / AWS WAF rule allowing only PhonePe gateway IP ranges to access `/api/payments/callback`. |
| **TLS / SSL Termination** | Enforce HTTPS (TLS 1.3) | Terminate TLS on reverse proxy (Nginx, Cloudflare, AWS ALB) with HSTS (`max-age=31536000; includeSubDomains; preload`). |
| **MongoDB Network Security** | IP Whitelisting | In MongoDB Atlas, disable `0.0.0.0/0` (open internet) and whitelist only the static egress IPs of the backend servers. |
| **Secret Management** | Automated Secret Injection | Inject `PHONEPE_SALT_KEY` and `JWT_SECRET` via environment secrets from AWS Secrets Manager or Vercel/Render encrypted env vars. |
| **Merchant Portal 2FA** | Account Security | Enforce hardware security keys (FIDO2 / YubiKey) or TOTP 2FA on the PhonePe Merchant Dashboard for all authorized owners. |
