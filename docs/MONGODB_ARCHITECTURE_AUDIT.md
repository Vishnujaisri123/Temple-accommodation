# Vadapalli Accommodation — Comprehensive MongoDB Database Architecture & Structure Audit

**Project:** Vadapalli Sri Venkateswara Swamy Temple Accommodation  
**Workspace:** `D:\Vadapalli Accommodation`  
**Audit Type:** Read-Only Technical Architecture & Source-Code Audit  
**Audit Date:** November 18, 2026  
**Auditor:** Senior Database & Systems Architect  

---

## Executive Summary

This document presents a comprehensive, read-only architectural audit of the MongoDB database powering the **Vadapalli Accommodation** platform. The audit examines the database connection topology, collection schemas, entity relationships, booking and payment lifecycles, real-time inventory locking, index performance, and data integrity based on both live MongoDB Atlas telemetry and complete backend source-code analysis.

---

## 1. Database Connection & Configuration

### 1.1 Connection Topology
- **Deployment Platform:** **MongoDB Atlas (Cloud SRV Replica Set)**
- **Cloud Provider & Host:** AWS / `cluster1.pitb7ob.mongodb.net`
- **Replica Set Shards:**
  - `ac-j8mqqqa-shard-00-00.pitb7ob.mongodb.net:27017`
  - `ac-j8mqqqa-shard-00-01.pitb7ob.mongodb.net:27017`
  - `ac-j8mqqqa-shard-00-02.pitb7ob.mongodb.net:27017`
- **Transport Security:** Mandatory TLS/SSL v1.2+ encryption on port 27017 with SNI negotiation.
- **Active Database Name:** `vadapalli`

### 1.2 Configuration Location & Environment Variables
- **Config File:** `server/.env`
- **Connection Code:** [server/src/config/db.ts](file:///d:/Vadapalli%20Accommodation/server/src/config/db.ts)
- **Environment Variables Used:**
  | Variable | Purpose | Classification |
  | :--- | :--- | :--- |
  | `MONGO_URI` | Atlas SRV connection string with database `vadapalli` | Confidential Secret |
  | `PORT` | Backend HTTP API port (Default: `5000`) | Configuration |
  | `NODE_ENV` | Environment indicator (`development` / `production`) | Configuration |
  | `JWT_SECRET` | Secret key used to sign 12-hour Owner JWT tokens | Confidential Secret |
  | `ADMIN_USERNAME` | Default seeded admin username (`owner`) | Sensitive Config |
  | `ADMIN_EMAIL` | Default seeded admin email (`owner@vadapallitemple.com`) | Sensitive Config |
  | `ADMIN_PASSWORD` | Default seeded admin password (hashed with bcrypt 12 rounds) | Confidential Secret |
  | `FRONTEND_URL` | Web client URL for PhonePe payment redirects | Configuration |
  | `BACKEND_URL` | Server URL for PhonePe server-to-server webhooks | Configuration |
  | `PHONEPE_MERCHANT_ID` | PhonePe Payment Gateway Merchant identifier | Sensitive API Key |
  | `PHONEPE_SALT_KEY` | PhonePe SHA-256 HMAC cryptographic signing salt | Confidential Secret |
  | `PHONEPE_SALT_INDEX` | PhonePe cryptographic key index | Configuration |
  | `PHONEPE_ENV` | Gateway environment (`UAT` sandbox vs `PROD`) | Configuration |

### 1.3 Driver & Connection Lifecycle
- **ODM / Driver:** **Mongoose v8.x** operating over the official MongoDB Node.js driver (`mongodb`).
- **Connection Lifecycle:** 
  1. Triggered on server start (`connectDB()` in `server/src/app.ts`).
  2. Mongoose initiates an asynchronous connection pool with `serverSelectionTimeoutMS: 4000`.
  3. Once connected, `seedDB()` executes to check collection occupancy and insert initial defaults if empty.
  4. Mongoose maintains persistent socket pools across HTTP requests with automatic reconnection.
- **Dual-Mode Development Architecture (Failover to In-Memory):**
  If MongoDB Atlas is unreachable (e.g. offline development, restricted proxy, or IP not whitelisted), `server/src/config/db.ts` intercepts the timeout and automatically spawns a local in-memory single-node replica set using `mongodb-memory-server` (`MongoMemoryReplSet`). This guarantees local tests and offline dev servers run with full MongoDB multi-document ACID transaction support.

---

## 2. Complete Collection Structure

The active database `vadapalli` contains exactly **5 collections**:

| Collection Name | Document Count (Live) | Model File Location | Core Purpose |
| :--- | :---: | :--- | :--- |
| **`accommodations`** | 3 | [server/src/models/Accommodation.ts](file:///d:/Vadapalli%20Accommodation/server/src/models/Accommodation.ts) | Master room inventory (Room 1, Room 2, Hall) |
| **`beds`** | 5 | [server/src/models/Bed.ts](file:///d:/Vadapalli%20Accommodation/server/src/models/Bed.ts) | Individual bookable beds (Bed 1 to 5) linked to the Hall |
| **`bookings`** | 3 | [server/src/models/Booking.ts](file:///d:/Vadapalli%20Accommodation/server/src/models/Booking.ts) | Reservation aggregate root (contains customer, dates, payments) |
| **`owners`** | 1 | [server/src/models/Owner.ts](file:///d:/Vadapalli%20Accommodation/server/src/models/Owner.ts) | Temple accommodation administrator account & audit login log |
| **`settings`** | 1 | [server/src/models/Settings.ts](file:///d:/Vadapalli%20Accommodation/server/src/models/Settings.ts) | Property metadata, UPI parameters, and GST configuration |

### Detailed Field-Level Catalog

#### 1. `accommodations`
| Field | Data Type | Required | Default | Constraints / Enums | References | Description |
| :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| `_id` | `ObjectId` | Yes | Auto | Unique Primary Key | — | Unique accommodation ID |
| `name` | `String` | Yes | — | E.g. "Room 1", "Room 2", "Hall" | — | Display title of accommodation |
| `type` | `String` | Yes | — | Enum: `['PRIVATE_ROOM', 'HALL']` | — | Accommodation category |
| `description`| `String` | Yes | — | Text description | — | Devotee-facing room description |
| `capacity` | `Object` | Yes | — | `{ adults: Number, children: Number }` | — | Maximum occupancy limits |
| `pricePerDay`| `Number` | Yes | — | E.g. 1000 (Room), 300 (Hall bed) | — | Base rate per 12-hour booking slot |
| `bathroomType`| `String`| Yes | — | E.g. "Attached", "Shared" | — | Bathroom configuration |
| `amenities` | `Array[String]`| No | `[]` | Freeform string list | — | Available amenities |
| `images` | `Array[String]`| No | `[]` | Image URL / static asset paths | — | Photo gallery paths |
| `active` | `Boolean` | No | `true` | Boolean flag | — | Master toggle to enable/disable room |
| `createdAt` | `Date` | Auto | Timestamp | Managed by Mongoose | — | Creation timestamp |
| `updatedAt` | `Date` | Auto | Timestamp | Managed by Mongoose | — | Last update timestamp |

#### 2. `beds`
| Field | Data Type | Required | Default | Constraints / Enums | References | Description |
| :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| `_id` | `ObjectId` | Yes | Auto | Unique Primary Key | — | Unique bed ID |
| `accommodationId` | `ObjectId` | Yes | — | Must be valid Accommodation `_id` | `accommodations` | Foreign Key to Hall accommodation |
| `bedNumber` | `Number` | Yes | — | 1, 2, 3, 4, 5 | — | Physical bed number inside the hall |
| `pricePerDay` | `Number` | Yes | — | E.g. 300 | — | Price per bed per 12-hour slot |
| `active` | `Boolean` | No | `true` | Boolean flag | — | Active status for individual bed |
| `createdAt` | `Date` | Auto | Timestamp | Managed by Mongoose | — | Creation timestamp |
| `updatedAt` | `Date` | Auto | Timestamp | Managed by Mongoose | — | Last update timestamp |

#### 3. `bookings`
| Field | Data Type | Required | Default | Constraints / Enums | References | Description |
| :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| `_id` | `ObjectId` | Yes | Auto | Unique Primary Key | — | Internal MongoDB identifier |
| `bookingId` | `String` | Yes | — | Unique, e.g. `VAD-2026-00001` | — | Devotee & Owner public reference ID |
| `customerName` | `String` | Yes | — | Primary guest name (min 2 chars) | — | Embedded customer name |
| `phone` | `String` | Yes | — | 10-digit mobile number | — | Embedded customer contact phone |
| `address` | `String` | Yes | — | City/town of origin | — | Devotee native place / residential address |
| `checkIn` | `Date` | Yes | — | UTC Date (represents Asia/Kolkata) | — | Check-in date and time |
| `checkOut` | `Date` | Yes | — | UTC Date (checkOut > checkIn) | — | Check-out date and time |
| `adults` | `Number` | Yes | 1 | Room: max 2, Hall: max 10 | — | Adult devotee count |
| `children` | `Number` | Yes | 0 | Room: max 2 | — | Children count |
| `childrenAges` | `Array[Number]`| No | `[]` | Ages below 15 | — | Ages of visiting children |
| `accommodationType`| `String` | Yes | — | Enum: `['PRIVATE_ROOM', 'HALL']` | — | Type of accommodation reserved |
| `accommodationId` | `ObjectId` | Yes | — | Valid accommodation ID | `accommodations` | Foreign Key to reserved room/hall |
| `bedIds` | `Array[ObjectId]`| No | `[]` | Required if type is `HALL` | `beds` | Array of Foreign Keys to Hall Beds |
| `baseAmount` | `Number` | Yes | — | `rate * slots * items` | — | Pre-tax accommodation charge |
| `gstRate` | `Number` | No | 0 | E.g. 12 | — | Applied GST percentage rate |
| `gstAmount` | `Number` | No | 0 | `(baseAmount * gstRate) / 100` | — | Calculated GST in INR |
| `totalAmount` | `Number` | Yes | — | `baseAmount + gstAmount` | — | Total payable amount |
| `paymentStatus` | `String` | No | `'PENDING'` | Enum: `['PENDING', 'SUBMITTED', 'VERIFIED', 'REJECTED']` | — | Payment state |
| `paymentReference` | `String` | No | — | UTR / PhonePe Transaction ID | — | Payment reference code |
| `bookingStatus` | `String` | No | `'PENDING_PAYMENT'` | Enum: `['PENDING_PAYMENT', 'PAYMENT_SUBMITTED', 'CONFIRMATION_PENDING', 'CONFIRMED', 'COMPLETED', 'REJECTED']` | — | Reservation lifecycle status |
| `policyAccepted` | `Boolean` | Yes | `true` | Strict no-cancellation acceptance | — | Policy acceptance confirmation |
| `policyAcceptedAt` | `Date` | No | — | Timestamp of policy acceptance | — | Audit timestamp |
| `paymentSubmittedAt` | `Date` | No | — | Timestamp when UTR was submitted | — | Audit timestamp |
| `paymentVerifiedAt` | `Date` | No | — | Timestamp when payment was verified | — | Audit timestamp |
| `confirmedAt` | `Date` | No | — | Timestamp when booking was confirmed | — | Audit timestamp |
| `completedAt` | `Date` | No | — | Timestamp when checkout finished | — | Audit timestamp |
| `adminNotes` | `String` | No | — | Notes from owner or system rejection reason | — | Operational audit remarks |
| `createdAt` | `Date` | Auto | Timestamp | Managed by Mongoose | — | Creation timestamp |
| `updatedAt` | `Date` | Auto | Timestamp | Managed by Mongoose | — | Last update timestamp |

#### 4. `owners`
| Field | Data Type | Required | Default | Constraints / Enums | References | Description |
| :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| `_id` | `ObjectId` | Yes | Auto | Unique Primary Key | — | Internal admin identifier |
| `username` | `String` | Yes | — | Unique, lowercase, trimmed | — | Owner login identifier |
| `email` | `String` | Yes | — | Unique, lowercase, trimmed | — | Owner email address |
| `passwordHash` | `String` | Yes | — | 12-round bcrypt hash | — | Secure hashed password |
| `role` | `String` | No | `'OWNER'` | Enum: `['OWNER']` | — | RBAC authorization role |
| `failedLoginAttempts`| `Number` | No | 0 | Integer counter | — | Counter for brute-force protection |
| `lockUntil` | `Date` | No | — | Lockout expiration timestamp | — | Account lockout timer (15 min after 5 fails) |
| `lastLogin` | `Date` | No | — | Last successful login | — | Activity tracking |
| `loginHistory` | `Array[Object]`| No | `[]` | Max 30 entries: `{ ip, timestamp, userAgent }` | — | Audit log of owner logins |
| `createdAt` | `Date` | Auto | Timestamp | Managed by Mongoose | — | Creation timestamp |
| `updatedAt` | `Date` | Auto | Timestamp | Managed by Mongoose | — | Last update timestamp |

#### 5. `settings`
| Field | Data Type | Required | Default | Constraints / Enums | References | Description |
| :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| `_id` | `ObjectId` | Yes | Auto | Unique Primary Key | — | Internal settings identifier |
| `propertyName` | `String` | No | `'Vadapalli Temple Accommodation'` | Freeform string | — | Property title |
| `phone` | `String` | No | `''` | Primary phone | — | Temple helpdesk phone |
| `whatsapp` | `String` | No | `''` | WhatsApp helpline | — | Helpline for devotee support |
| `address` | `String` | No | `''` | Full physical address | — | Temple address in Vadapalli |
| `locationLat` | `Number` | No | 0 | Latitude coordinate | — | Google Map GPS latitude |
| `locationLng` | `Number` | No | 0 | Longitude coordinate | — | Google Map GPS longitude |
| `mapUrl` | `String` | No | `''` | Direct Google Maps URL | — | Navigation link |
| `gstEnabled` | `Boolean` | No | `true` | Master tax toggle | — | Controls GST application on bookings |
| `gstPercent` | `Number` | No | 12 | Percentage | — | GST tax rate (standard: 12%) |
| `upiId` | `String` | No | `''` | E.g. `vadapalli@upi` | — | UPI payment address |
| `upiName` | `String` | No | `''` | UPI registered name | — | Name on UPI account |
| `createdAt` | `Date` | Auto | Timestamp | Managed by Mongoose | — | Creation timestamp |
| `updatedAt` | `Date` | Auto | Timestamp | Managed by Mongoose | — | Last update timestamp |

---

## 3. Mongoose Schema Analysis

### Schema Design & Architecture Principles
1. **Aggregate Root Pattern (`Booking`):**  
   Rather than creating separate collections for `customers`, `payments`, and `refunds`, the application utilizes an aggregate root pattern where devotee information and payment transaction states are embedded directly within the `Booking` document. This eliminates distributed multi-collection joins and ensures atomic updates during reservation lifecycles.
2. **Schema Methods on `Owner`:**  
   The `Owner` schema includes four custom instance methods:
   - `comparePassword(candidatePassword: string)`: Compares cleartext with stored bcrypt hash.
   - `isLocked()`: Evaluates `lockUntil > new Date()`.
   - `incrementFailedAttempts()`: Increments `failedLoginAttempts`; when `>= 5`, sets a 15-minute lock (`lockUntil = now + 15 min`).
   - `resetLock()`: Clears `failedLoginAttempts`, unsets `lockUntil`, and updates `lastLogin`.
3. **Soft Delete vs Active Flags:**  
   - The application does not use a soft-delete plugin or `deletedAt` timestamps.
   - For inventory (`accommodations`, `beds`), the boolean field `active` is toggled. Inactive items are excluded from availability calculations and devotee booking flows.
   - For reservations (`bookings`), cancellation is represented by transitioning `bookingStatus` and `paymentStatus` to `'REJECTED'`, with explanatory context stored in `adminNotes`.

---

## 4. Database Relationships (ER Diagram)

The following entity-relationship diagram illustrates the collections, relationship cardinalities, and embedded document structures:

```mermaid
erDiagram
    ACCOMMODATIONS ||--o{ BEDS : "has (1 to 5)"
    ACCOMMODATIONS ||--o{ BOOKINGS : "reserved in"
    BEDS }o--o{ BOOKINGS : "assigned in hall bookings"
    OWNERS ||--o{ LOGIN_HISTORY : "embeds audit log"
    SETTINGS ||--|| ACCOMMODATIONS : "configures global pricing & taxes"

    ACCOMMODATIONS {
        ObjectId _id PK
        string name
        string type "PRIVATE_ROOM | HALL"
        number pricePerDay "1000 | 300"
        object capacity "{ adults, children }"
        string bathroomType
        boolean active
    }

    BEDS {
        ObjectId _id PK
        ObjectId accommodationId FK
        number bedNumber "1 to 5"
        number pricePerDay "300"
        boolean active
    }

    BOOKINGS {
        ObjectId _id PK
        string bookingId UK "VAD-YYYY-XXXXX"
        string customerName "EMBEDDED DEVOTEE"
        string phone "EMBEDDED DEVOTEE"
        string address "EMBEDDED DEVOTEE"
        date checkIn
        date checkOut
        ObjectId accommodationId FK
        array_ObjectId bedIds FK
        number baseAmount
        number gstAmount
        number totalAmount
        string paymentStatus "PENDING | SUBMITTED | VERIFIED | REJECTED"
        string paymentReference "EMBEDDED UTR / PhonePe ID"
        string bookingStatus "PENDING_PAYMENT | CONFIRMED | REJECTED ..."
        boolean policyAccepted
    }

    OWNERS {
        ObjectId _id PK
        string username UK
        string email UK
        string passwordHash "Bcrypt (12 rounds)"
        string role "OWNER"
        number failedLoginAttempts
        date lockUntil
        date lastLogin
        array loginHistory "EMBEDDED AUDIT TRAIL"
    }

    SETTINGS {
        ObjectId _id PK
        string propertyName
        string phone
        string whatsapp
        boolean gstEnabled "true"
        number gstPercent "12"
        string upiId
    }
```

### Clarification on "Missing" Collections
An exhaustive source-code scan confirms the following architectural decisions:
- **No separate `users` or `customers` collection:** Devotee details are transient transactional data embedded inside each `Booking`.
- **No separate `payments` or `transactions` collection:** PhonePe transaction IDs, UTR references, amounts, and verification timestamps are stored directly on the `Booking` document.
- **No separate `availability` collection:** Availability is computed dynamically on the fly based on existing active bookings, preventing stale cache anomalies.
- **No separate `audit_logs` collection:** Admin authentication audit events are stored inside `Owner.loginHistory` (capped at the 30 most recent logins).

---

## 5. Booking & Payment Lifecycle

### 5.1 Booking Lifecycle Flowchart

```mermaid
flowchart TD
    A["Devotee selects Accommodation, Date & Time"] --> B["Zod Input Validation (@vadapalli/validation)"]
    B --> C["AvailabilityService: Check 12h Slots & Overlaps"]
    C -->|Slot Occupied| D["Return 400: Slot Unavailable"]
    C -->|Slot Available| E["MongoDB Session & ACID Transaction Initiated"]
    E --> F["Auto-clean Expired Bookings (>15 min)"]
    F --> G["Double-Booking Lock Check in Transaction"]
    G --> H["Calculate Base Amount + 12% GST = Total"]
    H --> I["Insert Booking (Status: PENDING_PAYMENT)"]
    I --> J["Commit ACID Transaction"]
    J --> K["Initiate PhonePe Gateway or Test Payment"]
    K --> L{"Payment Outcome"}
    L -->|PhonePe Webhook: PAYMENT_SUCCESS| M["Re-verify Overlap; Mark CONFIRMED & VERIFIED"]
    L -->|PhonePe Webhook: PAYMENT_ERROR| N["Mark REJECTED; Inventory Released"]
    L -->|No Payment within 15 mins| O["Auto-cleaner marks REJECTED; Inventory Released"]
    L -->|Manual UPI Submission| P["Mark PAYMENT_SUBMITTED; Awaiting Owner Verification"]
    P --> Q["Owner Dashboard: Verify UTR & Confirm Booking"]
    Q --> M
```

### 5.2 Status States Used in Code

#### `bookingStatus` States:
1. `PENDING_PAYMENT`: Initial hold created when customer clicks "Proceed to Payment". Holds the room/beds for **15 minutes**.
2. `PAYMENT_SUBMITTED`: Devotee submitted UPI UTR reference manually; awaiting owner bank verification.
3. `CONFIRMATION_PENDING`: Payment has been verified (either via webhook or UTR check), awaiting final owner confirmation or phone verification.
4. `CONFIRMED`: Room or beds are permanently reserved and locked. Customer is sent confirmation.
5. `COMPLETED`: Devotee has checked out after darshan.
6. `REJECTED`: Payment failed, was rejected by owner, or 15-minute reservation window expired. Inventory is immediately unlocked.

#### `paymentStatus` States:
1. `PENDING`: Payment initiation in progress.
2. `SUBMITTED`: Payment reference provided by customer.
3. `VERIFIED`: Payment confirmed by PhonePe webhook or verified by temple owner.
4. `REJECTED`: Payment failed, refunded, or rejected.

---

## 6. Inventory & Availability Architecture

### 6.1 Inventory Units
- **Private Rooms:** 2 identical units (`Room 1`, `Room 2`)
  - Capacity: Max 2 adults, 2 children (under 15).
  - Rate: **₹1,000** per 12-hour slot.
  - Bathroom: Attached.
- **Shared Hall Beds:** 5 independent single beds (`Bed 1` to `Bed 5`)
  - Capacity: 1 adult per bed.
  - Rate: **₹300** per bed per 12-hour slot.
  - Bathroom: Clean shared bathroom.

### 6.2 Billing Slots & Duration Calculation
The temple operates on **12-hour discrete billing blocks** tailored for devotee darshan schedules:
$$\text{numberOfSlots} = \max\left(1, \left\lceil \frac{\text{checkOut} - \text{checkIn}}{12 \text{ hours}} \right\rceil\right)$$
$$\text{Base Amount}_{\text{Room}} = \text{pricePerDay} \times \text{numberOfSlots}$$
$$\text{Base Amount}_{\text{Hall}} = \text{pricePerDay} \times \text{selectedBedsCount} \times \text{numberOfSlots}$$
$$\text{GST Amount} = \frac{\text{Base Amount} \times 12}{100}$$
$$\text{Total Amount} = \text{Base Amount} + \text{GST Amount}$$

### 6.3 Overlap Detection Formula
Two booking intervals $[A_{\text{start}}, A_{\text{end}}]$ and $[B_{\text{start}}, B_{\text{end}}]$ overlap if and only if:
$$A_{\text{start}} < B_{\text{end}} \quad \text{AND} \quad A_{\text{end}} > B_{\text{start}}$$
This is implemented in Mongoose as:
```javascript
{
  checkIn: { $lt: requestedCheckOut },
  checkOut: { $gt: requestedCheckIn }
}
```

### 6.4 Concurrency & Double-Booking Prevention
Double-booking is prevented through a **three-tier defensive barrier**:
1. **Application Layer (`AvailabilityService`):** Filters out occupied room and bed IDs before presenting options to the devotee.
2. **ACID Transaction Layer (`bookingController.ts`):** 
   - A MongoDB session is started (`mongoose.startSession()`).
   - `session.startTransaction()` executes.
   - An atomic query checks for overlapping bookings with statuses `CONFIRMED`, `PAYMENT_SUBMITTED`, `CONFIRMATION_PENDING`, or active `PENDING_PAYMENT` (<15 mins).
   - If an overlap exists, the transaction is aborted immediately.
3. **Gateway Pre-Check Layer (`paymentRoutes.ts`):** 
   - Before redirecting to PhonePe, another query re-verifies that no other devotee completed payment for the same slot while the user was on the checkout form.

---

## 7. Indexes & Performance Analysis

### 7.1 Existing Indexes (Verified from Live Atlas Cluster)

| Collection | Index Name | Index Key Specification | Type | Status |
| :--- | :--- | :--- | :---: | :---: |
| `settings` | `_id_` | `{ _id: 1 }` | Default PK | ✅ Optimal |
| `owners` | `_id_` | `{ _id: 1 }` | Default PK | ✅ Optimal |
| `owners` | `username_1` | `{ username: 1 }` | Unique | ✅ Optimal |
| `owners` | `email_1` | `{ email: 1 }` | Unique | ✅ Optimal |
| `accommodations` | `_id_` | `{ _id: 1 }` | Default PK | ✅ Optimal |
| `beds` | `_id_` | `{ _id: 1 }` | Default PK | ✅ Optimal |
| `bookings` | `_id_` | `{ _id: 1 }` | Default PK | ✅ Optimal |
| `bookings` | `bookingId_1` | `{ bookingId: 1 }` | Unique | ✅ Optimal |
| `bookings` | `accommodationId_1_checkIn_1_checkOut_1` | `{ accommodationId: 1, checkIn: 1, checkOut: 1 }` | Compound | ✅ High Performance |
| `bookings` | `bedIds_1_checkIn_1_checkOut_1` | `{ bedIds: 1, checkIn: 1, checkOut: 1 }` | Compound Multikey | ✅ High Performance |

### 7.2 Index Recommendations (Non-Destructive)

While the current compound indexes efficiently accelerate overlap queries, the following indexes are recommended as traffic scales:

1. **Customer Phone Lookup on `bookings`:**
   - *Current Behavior:* Devotees look up their reservation status using 10-digit mobile number (`GET /api/bookings/status/:bookingId` searches `{ phone: searchParam }`).
   - *Recommendation:*
     ```javascript
     bookingSchema.index({ phone: 1, createdAt: -1 });
     ```
   - *Impact:* Prevents collection scans when devotees check booking status by phone number.

2. **Booking Status & Expiration on `bookings`:**
   - *Current Behavior:* The 15-minute expiration cleaner queries `{ bookingStatus: 'PENDING_PAYMENT', createdAt: { $lt: fifteenMinutesAgo } }`.
   - *Recommendation:*
     ```javascript
     bookingSchema.index({ bookingStatus: 1, createdAt: 1 });
     ```
   - *Impact:* Makes the 15-minute auto-expiry cleaner an instant $O(\log N)$ index range lookup.

3. **Foreign Key Index on `beds.accommodationId`:**
   - *Current Behavior:* `Bed.find({ accommodationId: hall._id })` performs a scan across all bed documents.
   - *Recommendation:*
     ```javascript
     bedSchema.index({ accommodationId: 1, active: 1 });
     ```

---

## 8. Existing Live Data Telemetry

Live data telemetry gathered from the active cluster:

### Summary Matrix
- **`settings`:** 1 record (Property: *Vadapalli Sri Venkateswara Swamy Accommodation*, GST: 12% Enabled, UPI configured).
- **`accommodations`:** 3 records (Room 1 @ ₹1,000, Room 2 @ ₹1,000, Hall @ ₹300; all active).
- **`beds`:** 5 records (Beds 1 through 5, all active and correctly referencing the Hall).
- **`owners`:** 1 record (User: `owner`, Email: `owner@vadapallitemple.com`, Bcrypt hash verified, last login: Nov 15, 2026).
- **`bookings`:** 3 records:
  - `VAD-2026-00001`: Test booking created Nov 17, Status: `REJECTED`, Payment: `REJECTED`.
  - `VAD-2026-00002`: Test booking created Nov 17, Status: `PENDING_PAYMENT`, Base: ₹1,000, GST: ₹120, Total: ₹1,120.
  - `VAD-2026-00003`: Test booking created Nov 17, Status: `PENDING_PAYMENT`, Base: ₹1,000, GST: ₹120, Total: ₹1,120.

### Integrity Verification Findings
- **Orphan Reference Check:** **0 Orphan References.** Every single `accommodationId` and `bedIds` entry in `bookings` points to a valid document in `accommodations` and `beds`. Every bed points to the valid Hall document.
- **Duplicate Checks:** **0 Duplicates.** All `bookingId`, `username`, and `email` entries are unique.
- **Field Completeness:** 100% of required fields (`customerName`, `phone`, `checkIn`, `checkOut`, `totalAmount`) are fully populated.

---

## 9. Backup & Safe Cleanup Recommendations

### 9.1 Database Backup Strategy
To create a complete backup before any maintenance:

```powershell
# Export all collections using mongodump (replace credentials safely)
mongodump --uri="mongodb+srv://<user>:<password>@cluster1.pitb7ob.mongodb.net/vadapalli" --out="./backup/vadapalli_$(Get-Date -Format 'yyyyMMdd_HHmmss')"
```

Alternatively, use MongoDB Atlas Console -> **Cluster1** -> **Backup** -> **Take Snapshot Now** for an instantaneous cloud-level snapshot.

### 9.2 Data Classification & Cleanup Boundary

| Collection | Classification | Action During Test Data Cleanup | Reason |
| :--- | :--- | :---: | :--- |
| **`owners`** | Essential Auth & Security | 🛡️ **STRICTLY PRESERVE** | Contains owner login credentials, password hashes, and lockout state. |
| **`accommodations`**| Essential Inventory & Master Data | 🛡️ **STRICTLY PRESERVE** | Contains Room 1, Room 2, and Hall inventory configuration. |
| **`beds`** | Essential Inventory & Master Data | 🛡️ **STRICTLY PRESERVE** | Contains physical bed definitions (Beds 1 to 5). |
| **`settings`** | Essential System Configuration | 🛡️ **STRICTLY PRESERVE** | Contains property details, UPI ID, and 12% GST rules. |
| **`bookings`** | Transactional Data | 🧹 **SAFE FOR CLEANUP** | Contains test bookings, mock customer details, and test payment records. |

### 9.3 Cascading Deletion Considerations
- Because customer details and payment transactions are **embedded directly within each `Booking` document**, deleting test records from `bookings` does **not require deleting records from other collections**.
- No dangling or orphan customer/payment records can be left behind.
- Deleting test records:
  ```javascript
  // Safely removes all test reservations while preserving inventory, pricing, settings, and admin logins
  await db.collection('bookings').deleteMany({});
  ```

---

## 10. Audit Conclusion

The database architecture of Vadapalli Accommodation adheres to modern MongoDB best practices:
1. High-throughput aggregate root modeling for reservations.
2. Full multi-document ACID transactions with real-time overlap checking.
3. Automated 15-minute hold timeouts to prevent inventory hoarding.
4. Embedded audit trails for administrative security.
5. Zero orphaned records and complete referential integrity.
