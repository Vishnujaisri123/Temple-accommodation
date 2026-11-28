# Production Secure Deployment & Database Hardening Guide

**Project:** Vadapalli Sri Venkateswara Swamy Accommodation  
**Document:** Production Security, Networking, HTTPS & Telemetry Architecture

---

## 1. Restricting Database Access from the Public Internet

Direct access to the MongoDB database from the public internet must be strictly prohibited. Database instances should only accept incoming TCP traffic on port 27017 from authenticated application servers located within the same virtual network or trusted IP allowlist.

### 1.1. Cloud Database (MongoDB Atlas) Architecture

```
+-------------------------------------------------------------------------+
|                              PUBLIC INTERNET                            |
+-------------------------------------------------------------------------+
                                     |
                          HTTPS (Port 443) Only
                                     v
+-------------------------------------------------------------------------+
|                  VPC / CLOUD PROVIDER (AWS / GCP / Vercel)              |
|                                                                         |
|   +-----------------------------------------------------------------+   |
|   |                      Application Backend                        |   |
|   |           (Vadapalli Node.js/Express Server: Port 5000)         |   |
|   |                      IP: 198.51.100.25                          |   |
|   +-----------------------------------------------------------------+   |
+-------------------------------------------------------------------------+
                                     |
                       TLS Encrypted TCP (Port 27017)
                       Restricted Allowlist: 198.51.100.25/32 ONLY
                                     v
+-------------------------------------------------------------------------+
|                         MongoDB Atlas Cluster                           |
|                                                                         |
|   [!] Network Access List: 198.51.100.25/32 (Application IP)            |
|   [X] BLOCKED: 0.0.0.0/0 (Public Internet Strictly Prohibited)          |
|   [*] Enforced TLS 1.3 Wire Encryption with Valid CA Certificates       |
|   [*] SCRAM-SHA-256 Authentication                                      |
+-------------------------------------------------------------------------+
```

#### Atlas Network Hardening Steps:
1. Navigate to **MongoDB Atlas $\rightarrow$ Security $\rightarrow$ Network Access**.
2. **Delete `0.0.0.0/0`**: Never leave the "Allow Access from Anywhere" rule enabled in production.
3. **Add Application Server IP**: Add only the specific static egress IP of the backend service (e.g. `<backend-host-ip>/32`).
4. **VPC Peering or Private Service Connect**: For enterprise AWS/GCP deployments, establish a private VPC peering connection so database traffic never leaves cloud provider private backbones.
5. **Database User Privileges**: Use a dedicated application database user with `readWrite` role scoped strictly to the `vadapalli_prod` database, never an administrative `atlasAdmin` account.

### 1.2. Self-Hosted MongoDB Configuration (`mongod.conf`)

If hosting MongoDB on a virtual machine (EC2 / Compute Engine / Dedicated VPS):

```yaml
# /etc/mongod.conf
net:
  port: 27017
  # Bind ONLY to localhost or internal private network interface; NEVER 0.0.0.0
  bindIp: 127.0.0.1,10.0.1.15
  tls:
    mode: requireTLS
    certificateKeyFile: /etc/ssl/mongodb.pem
    CAFile: /etc/ssl/ca.pem

security:
  authorization: enabled # Enforce SCRAM-SHA-256 authentication

systemLog:
  destination: file
  path: /var/log/mongodb/mongod.log
  logAppend: true
```

#### OS Firewall Rules (UFW / Iptables / AWS Security Groups):
```bash
# Allow MongoDB port 27017 ONLY from the specific application server internal IP
sudo ufw default deny incoming
sudo ufw allow from 10.0.1.20 to any port 27017 proto tcp
sudo ufw enable
```

---

## 2. HTTPS & Transport Layer Security

All traffic between pilgrims, temple administrators, and the application must be encrypted in transit via HTTPS with modern cipher suites.

### 2.1. In-App HTTPS Enforcement
- **Reverse Proxy Protocol Trust**: `app.set('trust proxy', 1)` in [app.ts](file:///d:/Vadapalli%20Accommodation/server/src/app.ts) ensures headers set by Cloudflare, AWS ALB, NGINX, or Vercel (`X-Forwarded-Proto`, `X-Forwarded-For`) are trusted.
- **Automatic 301 Redirection**: In [httpsEnforcer.ts](file:///d:/Vadapalli%20Accommodation/server/src/middleware/httpsEnforcer.ts), any request arriving over plain HTTP (`x-forwarded-proto === 'http'`) is permanently redirected (HTTP 301) to HTTPS.
- **HSTS Preload**: Sets `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload` (2 years), preventing SSL stripping attacks and qualifying for browser HSTS preload inclusion.

### 2.2. Reverse Proxy Configuration Example (NGINX)

```nginx
# Redirect HTTP to HTTPS
server {
    listen 80;
    server_name api.vadapallitemple.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name api.vadapallitemple.com;

    ssl_certificate /etc/letsencrypt/live/api.vadapallitemple.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/api.vadapallitemple.com/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers on;
    ssl_ciphers HIGH:!aNULL:!MD5;

    location / {
        proxy_pass http://127.0.0.1:5000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

---

## 3. Secret Management & Secure Configuration

### 3.1. Rules for Storing Secrets
1. **Never Commit Secrets to Source Control**: `.env` files and `.pem`/`.key` files are strictly excluded via `.gitignore`.
2. **Use Cloud Secret Managers**:
   - **AWS**: AWS Secrets Manager or Parameter Store.
   - **GCP**: Google Cloud Secret Manager.
   - **Vercel / Render / Railway**: Native encrypted project environment variables.
3. **Automated Startup Verification**:
   - [envValidator.ts](file:///d:/Vadapalli%20Accommodation/server/src/config/envValidator.ts) checks that `JWT_SECRET`, `MONGO_URI`, and `ADMIN_PASSWORD` satisfy security invariants before the server accepts traffic.
   - In `production`, any placeholder or weak secret halts the boot process immediately (`process.exit(1)`).

---

## 4. Security Logging & Anomaly Detection Telemetry

The platform provides a dual-mode structured logging engine in [securityLogger.ts](file:///d:/Vadapalli%20Accommodation/server/src/utils/securityLogger.ts) and [securityAuditMiddleware.ts](file:///d:/Vadapalli%20Accommodation/server/src/middleware/securityAuditMiddleware.ts).

### 4.1. Monitored Events & Thresholds

| Event Type | Trigger Condition | Severity | Action Taken |
| :--- | :--- | :--- | :--- |
| `AUTH_LOGIN_SUCCESS` | Successful admin login | `INFO` | Logs IP, user, timestamp |
| `AUTH_LOGIN_FAILED` | Incorrect password or unknown user | `WARN` | Increments failure counter, logs IP |
| `AUTH_ACCOUNT_LOCKED` | 5 failed login attempts reached | `SECURITY_ALERT` | Temporarily locks account for 15m |
| `IDOR_ACCESS_DENIED` | Missing/mismatched booking token or phone | `WARN` | Logs target `bookingId`, caller IP |
| `ENDPOINT_SCANNING_DETECTED` | $\ge 5$ `404 Not Found` in 2 minutes | `SECURITY_ALERT` | Flags automated vulnerability scanner |
| `UNUSUAL_TRAFFIC_BURST` | $\ge 60$ requests in 10 seconds | `SECURITY_ALERT` | Flags scraper or DoS bot surge |
| `RATE_LIMIT_EXCEEDED` | Exceeded endpoint rate limit | `WARN` | Emits HTTP 429 with Retry-After header |
| `API_SERVER_ERROR` | HTTP 5xx unexpected exceptions | `ERROR` | Logs error internally, sanitizes client message |

### 4.2. Sensitive Data Redaction
The logger automatically replaces sensitive payload parameters with `[REDACTED_SECRET]` to prevent leaks in centralized logs:
- `password`, `passwordHash`
- `token`, `jwt_secret`
- `auth_token`, `authorization`, `cookie`
- `phonepe_salt_key`, `salt`
- `creditCard`, `cvv`, `utrReference`

---

## 5. Abuse Protection, Bot Defense & Rate Limiting

The Vadapalli Accommodation platform employs a multi-tiered defense-in-depth system to defeat automated bots, credential stuffers, sequential scrapers, and denial-of-service surges.

### 5.1. Rate Limiting Architecture

| Target Route / Action | Limiter | Window | Max Requests | Keying Strategy | Response on Breach |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST /api/admin/login` | `loginRateLimiter` | 15 mins | 5 attempts | IP address | `429 Too Many Requests` |
| `POST /api/admin/register` | `accountCreationRateLimiter` | 1 hour | 3 registrations | IP address | `429 Too Many Requests` |
| `POST /api/ai/darshan-guidance` | `aiGenerationRateLimiter` | 1 min | 5 prompts | IP address | `429 Too Many Requests` |
| `POST /api/bookings` | `bookingCreationRateLimiter` | 15 mins | 5 reservations | IP address | `429 Too Many Requests` |
| `GET /api/bookings/availability` | `scrapingProtectionRateLimiter` | 1 min | 30 requests | IP address | `429 Too Many Requests` |
| `GET /api/bookings/status/:id` | `scrapingProtectionRateLimiter` | 1 min | 30 requests | IP address | `429 Too Many Requests` |
| `POST /api/payments/initiate` | `paymentInitiationRateLimiter` | 15 mins | 10 starts | IP address | `429 Too Many Requests` |
| All `/api/*` endpoints | `generalApiRateLimiter` | 1 min | 100 requests | IP address | `429 Too Many Requests` |

### 5.2. Bot & Automated Tool Detection (`botProtectionMiddleware`)
- **Automated Tool Signatures**: Rejects requests presenting User-Agent signatures matching headless browsers and scraping utilities (`python-requests`, `scrapy`, `aiohttp`, `httpx`, `curl`, `wget`, `headlesschrome`, `phantomjs`, `selenium`, `puppeteer`, `playwright`, `sqlmap`, `nikto`, `gobuster`, etc.) with `403 Forbidden`.
- **Empty User-Agent Guard**: Mutating HTTP verbs (`POST`, `PUT`, `PATCH`, `DELETE`) with missing or empty User-Agent strings are blocked.
- **Webhook Exemption**: Webhook endpoints (`/api/payments/callback`) from PhonePe payment gateways and requests with valid admin authorization Bearer tokens are exempt from User-Agent filtering.

### 5.3. Invisible Honeypot Defense (`honeypotMiddleware`)
- Invisible honeypot form fields (`website_hp`, `company_hp`, `fax_number_hp`) are embedded into public submission forms (CSS hidden with `display:none; position:absolute; left:-9999px;` and `tabIndex="-1"`).
- Humans never populate these fields. Automated bots scan form DOMs and fill every input.
- Submissions containing any non-empty honeypot field are immediately rejected (`400 Bad Request`) and assigned 3 infraction points, triggering immediate IP quarantine.

### 5.4. Sequential ID Scraping Defense (`antiScrapingMiddleware`)
- Devotees check only their own booking status. Automated scrapers iterate through sequential booking identifiers (e.g., `VAD-2026-00001`, `VAD-2026-00002`).
- The middleware tracks distinct booking IDs accessed per unauthenticated IP over a 60-second window.
- Querying more than 8 unique booking IDs within 60 seconds triggers `429 Too Many Requests` and applies abuse penalty points.

### 5.5. Dynamic IP Quarantine (`quarantineMiddleware`)
- IP infractions are tracked in a sliding 15-minute window (`recordAbuseInfraction(ip, points)`):
  - Bot User-Agent violation: 1 point.
  - Rate limit breach: 1 point.
  - Sequential ID scraping attempt: 2 points.
  - Honeypot trigger: 3 points (instant quarantine).
- Accumulating $\ge 3$ points places the offending IP in quarantine for 15 minutes.
- All subsequent requests from quarantined IPs are halted at the application perimeter with `403 Forbidden` and `Retry-After: 900` headers.

---

## 6. Secrets & Credentials Isolation Architecture

To ensure zero secrets leakage across client bundles, version control repositories, and CI/CD pipelines, the application enforces strict boundaries between frontend and backend environments:

### 6.1. Frontend Zero-Secret Enforcement
- **Vite Namespace Boundary**: The frontend (`apps/web`) accesses environment variables exclusively via `import.meta.env`. Only variables explicitly prefixed with `VITE_` (such as `VITE_API_URL`) are bundled into client code.
- **Client Bundle Isolation**:
  - No database connection strings (`mongodb://`, `mongodb+srv://`).
  - No database drivers or ORM/ODM modules (`mongoose`).
  - No payment gateway private keys or salts (`PHONEPE_SALT_KEY`).
  - No cryptographic signing keys (`JWT_SECRET`).
  - No administrative fallback passwords.
- **Frontend .gitignore Protection**: [apps/web/.gitignore](file:///d:/Vadapalli%20Accommodation/apps/web/.gitignore) strictly ignores all `.env*` files (`.env`, `.env.*`, `*.env`). A safe reference template is maintained at [apps/web/.env.example](file:///d:/Vadapalli%20Accommodation/apps/web/.env.example).

### 6.2. Server-Side Secret Management & Runtime Invariants
- **Backend-Only Secret Execution**: Sensitive credentials reside solely on the backend host (`server/.env`) or cloud key management systems (AWS Secrets Manager, GCP Secret Manager, Vault).
- **Production Guardrails**: [envValidator.ts](file:///d:/Vadapalli%20Accommodation/server/src/config/envValidator.ts) evaluates security invariants during boot and aborts execution if:
  - `JWT_SECRET` is missing, shorter than 32 characters (256-bit entropy), or using repository placeholder keys.
  - `MONGO_URI` is unconfigured.
  - `ADMIN_PASSWORD` is using default values (`Vadapalli@2026`) or fails complexity standards.
  - `PHONEPE_SALT_KEY` is missing or configured with UAT sandbox keys while `PHONEPE_ENV=PROD`.
- **Telemetry Redaction**: [securityLogger.ts](file:///d:/Vadapalli%20Accommodation/server/src/utils/securityLogger.ts) sanitizes all log outputs by redacting sensitive keys (`password`, `token`, `salt`, `secret`, `jwt_secret`, `phonepe_salt_key`, `authorization`) with `[REDACTED_SECRET]`.

### 6.3. Repository History Hygiene
- All repository history and active branches are verified via automated secret auditing (`npm run test:secrets --workspace=server`), guaranteeing zero committed `.env` files, certificates, or private keys.

---

## 7. Strict Input Validation, Injection Prevention & Upload Security

The system enforces strict input typing and multi-layered sanitization across all entry points (forms, APIs, query parameters, route parameters, and uploads):

### 7.1. Injection Defense Architecture

| Injection Class | Vulnerability Vector | Defense & Mitigation | Response on Breach |
| :--- | :--- | :--- | :--- |
| **NoSQL / Query Injection** | Keys starting with `$` or containing `.`, query operator objects (`$where`, `$gt`, `$ne`, `$regex`, `$in`) in bodies or query strings | [sanitizationMiddleware.ts](file:///d:/Vadapalli%20Accommodation/server/src/middleware/sanitizationMiddleware.ts) recursively inspects `req.body`, `req.query`, and `req.params`. Rejects dotted keys, operator objects, and non-primitive query params | `400 Bad Request` |
| **Command Injection** | Shell metacharacters (`;`, `\|`, `&`, `` ` ``, `$()`, `<()`, `> /dev/`) | Scans string inputs for command execution syntax, piping, or shell substitution before processing | `400 Bad Request` |
| **Script Injection (XSS)** | HTML tags (`<script>`, `<iframe>`, `<object>`, `<embed>`), inline handlers (`onerror=`, `onload=`), `javascript:` URIs | Strips HTML tags, neutralizes inline event handlers, and strictly validates URL protocols (`https://` or `http://` only) | `400 Bad Request` or Tag Stripped |
| **ReDoS (RegEx DoS)** | Nested quantifier patterns (e.g. `((a+)+)+$`) in search queries | `escapeRegex()` escapes all special characters (`.*+?^${}()\|[]\`) before building dynamic `RegExp` filters in MongoDB queries | Safe literal pattern match in $< 10\text{ms}$ |
| **Unsafe File Uploads** | Unauthorized `multipart/form-data`, executable scripts (`.php`, `.exe`, `.sh`, `.svg`, `.html`), path traversal (`../../`) | [fileUploadSecurity.ts](file:///d:/Vadapalli%20Accommodation/server/src/middleware/fileUploadSecurity.ts) blocks unconfigured multipart requests, enforces filename path traversal validation, and rejects dangerous executable extensions | `415 Unsupported Media Type` or `400 Bad Request` |

### 7.2. Strict Schema Validation (`packages/validation/schemas.ts`)
- **Booking Submission**: `BookingRequestSchema` validates `customerName` (`/^[a-zA-Z\s.'-]+$/`), 10-digit Indian mobile number (`/^[0-9]{10}$/`), 24-character hexadecimal MongoDB ObjectIds for `accommodationId` and `bedIds`, future check-in dates, and applies `.strict()` to reject any unrecognized/injected fields.
- **Admin Operations**: `AdminLoginSchema`, `AdminRegisterSchema`, `ForgotPasswordSchema`, `ResetPasswordSchema`, `ChangePasswordSchema`, and `SettingsUpdateSchema` enforce strict field whitelisting and type coercion, barring mass-assignment vulnerabilities.
- **AI Temple Advisory**: `AiGuidanceSchema` enforces prompt bounds (3–500 chars), blocks HTML/script markup, and defends against prompt injection / jailbreak patterns.



