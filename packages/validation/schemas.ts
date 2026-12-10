import { z } from 'zod';

/**
 * Strict Devotee Accommodation Booking Request Schema
 * Enforces strong types, character whitelisting, script injection defense, and .strict()
 */
export const BookingRequestSchema = z.object({
  customerName: z
    .string()
    .min(2, "Name must be at least 2 characters")
    .max(100, "Name cannot exceed 100 characters")
    .regex(/^[a-zA-Z\s.'-]+$/, "Name can only contain alphabetic letters, spaces, dots, hyphens, and apostrophes"),
  phone: z
    .string()
    .regex(/^[0-9]{10}$/, "Phone number must be exactly 10 digits"),
  address: z
    .string()
    .min(5, "Address must be at least 5 characters")
    .max(300, "Address cannot exceed 300 characters")
    .refine((val) => !/[<>]/.test(val), { message: "Address cannot contain HTML tags or script injection" }),
  checkIn: z
    .string()
    .refine((date) => !isNaN(Date.parse(date)), { message: "Invalid check-in date" }),
  checkOut: z
    .string()
    .refine((date) => !isNaN(Date.parse(date)), { message: "Invalid check-out date" }),
  adults: z
    .number()
    .int()
    .min(1, "At least one adult is required")
    .max(10, "Exceeded maximum allowed adults"),
  children: z
    .number()
    .int()
    .min(0)
    .max(10, "Exceeded maximum allowed children"),
  childrenAges: z
    .array(z.number().int().min(0).max(14)),
  accommodationType: z
    .enum(['PRIVATE_ROOM', 'HALL']),
  accommodationId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, "Accommodation ID must be a valid 24-character hexadecimal identifier"),
  bedIds: z
    .array(z.string().regex(/^[0-9a-fA-F]{24}$/, "Bed ID must be a valid 24-character identifier"))
    .optional(),
  policyAccepted: z.literal(true, {
    errorMap: () => ({ message: "You must accept the booking policy" })
  }),
  website_hp: z.string().max(100).optional(),
}).strict().refine((data) => {
  const checkInTime = new Date(data.checkIn).getTime();
  // 5-minute safety buffer for network delay/clock skew
  return checkInTime >= Date.now() - 5 * 60 * 1000;
}, {
  message: "Check-in date and time cannot be in the past",
  path: ["checkIn"]
}).refine((data) => {
  const checkInTime = new Date(data.checkIn).getTime();
  const checkOutTime = new Date(data.checkOut).getTime();
  return checkOutTime > checkInTime;
}, {
  message: "Check-out date and time must be after check-in date and time",
  path: ["checkOut"]
});

/**
 * Strict Availability Query Schema
 */
export const AvailabilityQuerySchema = z.object({
  checkIn: z.string().refine((d) => !isNaN(Date.parse(d)), { message: "Invalid checkIn date" }),
  checkOut: z.string().refine((d) => !isNaN(Date.parse(d)), { message: "Invalid checkOut date" }),
  durationHours: z.coerce.number().positive().max(168).optional()
});

/**
 * Strict Payment Submission Schema (Devotee UTR submission)
 * Accepts either paymentReference or utrReference, along with optional ownership token/phone and honeypot field
 */
export const PaymentSubmissionSchema = z.object({
  paymentReference: z
    .string()
    .min(4, "Payment reference must be at least 4 characters")
    .max(60, "Payment reference cannot exceed 60 characters")
    .regex(/^[a-zA-Z0-9_-]+$/, "Payment reference can only contain alphanumeric characters, hyphens, and underscores")
    .optional(),
  utrReference: z
    .string()
    .min(4, "UTR reference must be at least 4 characters")
    .max(60, "UTR reference cannot exceed 60 characters")
    .regex(/^[a-zA-Z0-9_-]+$/, "UTR reference can only contain alphanumeric characters, hyphens, and underscores")
    .optional(),
  token: z.string().max(512).optional(),
  phone: z.string().regex(/^[0-9]{10}$/, "Phone number must be exactly 10 digits").optional(),
  verifyPhone: z.string().regex(/^[0-9]{10}$/, "Phone number must be exactly 10 digits").optional(),
  website_hp: z.string().max(100).optional()
}).strict().refine((data) => !!(data.paymentReference || data.utrReference), {
  message: "Payment reference or UTR reference is required",
  path: ["paymentReference"]
});

/**
 * Strict Admin Login Schema
 */
export const AdminLoginSchema = z.object({
  username: z
    .string()
    .min(1, "Username/Email is required")
    .max(100, "Username/Email cannot exceed 100 characters")
    .regex(/^[a-zA-Z0-9_.@-]+$/, "Username/Email contains invalid characters"),
  password: z
    .string()
    .min(1, "Password is required")
    .max(128, "Password cannot exceed 128 characters")
}).strict();

/**
 * Strict Admin Registration Schema
 */
export const AdminRegisterSchema = z.object({
  username: z
    .string()
    .min(3, "Username must be at least 3 characters")
    .max(50, "Username cannot exceed 50 characters")
    .regex(/^[a-zA-Z0-9_-]+$/, "Username can only contain alphanumeric characters, hyphens, and underscores"),
  email: z
    .string()
    .email("Valid email address is required")
    .max(100, "Email cannot exceed 100 characters"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password cannot exceed 128 characters"),
  registrationSecret: z.string().max(256).optional(),
  website_hp: z.string().max(100).optional()
}).strict();

/**
 * Strict Forgot Password Schema
 */
export const ForgotPasswordSchema = z.object({
  email: z.string().email("Valid email address is required").max(100)
}).strict();

/**
 * Strict Reset Password Schema
 */
export const ResetPasswordSchema = z.object({
  token: z.string().min(10, "Token too short").max(256).regex(/^[a-zA-Z0-9_-]+$/, "Invalid token format"),
  newPassword: z.string().min(8, "New password must be at least 8 characters").max(128)
}).strict();

/**
 * Strict Change Password Schema
 */
export const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required").max(128),
  newPassword: z.string().min(8, "New password must be at least 8 characters").max(128)
}).strict();

/**
 * Strict Verify Email Schema
 */
export const VerifyEmailSchema = z.object({
  token: z.string().min(10, "Token too short").max(256).regex(/^[a-zA-Z0-9_-]+$/, "Invalid token format")
}).strict();

/**
 * Strict Settings Update Schema
 */
export const SettingsUpdateSchema = z.object({
  propertyName: z.string().min(2).max(150).regex(/^[^<>]*$/, "Property name cannot contain HTML").optional(),
  phone: z.string().regex(/^[0-9+ -]{10,20}$/, "Invalid phone number format").optional(),
  whatsapp: z.string().regex(/^[0-9+ -]{10,20}$/, "Invalid WhatsApp number format").optional(),
  address: z.string().max(300).regex(/^[^<>]*$/, "Address cannot contain HTML").optional(),
  mapUrl: z.string().url().refine((u) => /^https?:\/\//i.test(u), "Only HTTP/HTTPS URLs permitted").optional(),
  gstEnabled: z.boolean().optional(),
  gstPercent: z.number().min(0).max(100).optional(),
  upiId: z.string().regex(/^[a-zA-Z0-9.\-_@]+$/, "Invalid UPI ID format").max(100).optional(),
  upiName: z.string().max(100).optional(),
  currentPassword: z.string().max(128).optional(),
  room1Price: z.number().min(0).max(100000).optional(),
  room2Price: z.number().min(0).max(100000).optional(),
  hallBedPrice: z.number().min(0).max(100000).optional()
}).strict();

/**
 * Strict Booking Status Search & Lookup Params
 */
export const BookingIdParamSchema = z.object({
  id: z.string().regex(/^(VAD-\d{4}-\d{5}|[0-9a-fA-F]{24})$/i, "Invalid Booking identifier format")
});

/**
 * Strict Admin Action Schemas
 */
export const VerifyPaymentSchema = z.object({
  utrReference: z.string().max(50).regex(/^[a-zA-Z0-9_-]+$/, "Invalid UTR format").optional()
}).strict();

export const RejectBookingSchema = z.object({
  reason: z.string().max(300).regex(/^[^<>]*$/, "Reason cannot contain HTML").optional()
}).strict();

export const InventoryToggleSchema = z.object({
  type: z.enum(['ROOM', 'BED']),
  id: z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid ID format"),
  active: z.boolean()
}).strict();

/**
 * Strict AI Temple Guidance Prompt Schema
 */
export const AiGuidanceSchema = z.object({
  question: z
    .string()
    .min(3, "Question must be at least 3 characters")
    .max(500, "Question cannot exceed 500 characters")
    .refine((val) => !/[<>]/.test(val), { message: "Question cannot contain HTML tags or script markup" }),
  website_hp: z.string().max(100).optional()
}).strict();

/**
 * Strict Razorpay Order Creation Schema
 */
export const RazorpayOrderCreateSchema = z.object({
  bookingId: z.string().regex(/^VAD-\d{4}-\d{5}$/i, "Invalid Booking identifier format"),
  token: z.string().max(512).optional(),
  phone: z.string().regex(/^[0-9]{10}$/, "Phone number must be exactly 10 digits").optional(),
  website_hp: z.string().max(100).optional()
}).strict();

/**
 * Strict Razorpay Checkout Signature Verification Schema
 */
export const RazorpayVerifyPaymentSchema = z.object({
  bookingId: z.string().regex(/^VAD-\d{4}-\d{5}$/i, "Invalid Booking identifier format"),
  razorpay_order_id: z.string().min(6).max(100).regex(/^[a-zA-Z0-9_-]+$/, "Invalid Razorpay Order ID"),
  razorpay_payment_id: z.string().min(6).max(100).regex(/^[a-zA-Z0-9_-]+$/, "Invalid Razorpay Payment ID"),
  razorpay_signature: z.string().min(16).max(256).regex(/^[a-fA-F0-9]+$/, "Invalid Razorpay signature format"),
  token: z.string().max(512).optional(),
  phone: z.string().regex(/^[0-9]{10}$/, "Phone number must be exactly 10 digits").optional(),
  website_hp: z.string().max(100).optional()
}).strict();

/**
 * Strict Razorpay Payment Failure / Abandonment Logging Schema
 */
export const RazorpayPaymentFailedSchema = z.object({
  bookingId: z.string().regex(/^VAD-\d{4}-\d{5}$/i, "Invalid Booking identifier format"),
  reason: z.string().max(300).regex(/^[^<>]*$/).optional(),
  code: z.string().max(100).regex(/^[a-zA-Z0-9_.-]*$/).optional(),
  token: z.string().max(512).optional(),
  phone: z.string().regex(/^[0-9]{10}$/, "Phone number must be exactly 10 digits").optional(),
  releaseHold: z.boolean().optional()
}).strict();

/**
 * Strict Owner MFA Verification Schemas
 */
export const AdminMfaVerifySchema = z.object({
  totpCode: z.string().min(6).max(16).regex(/^[a-zA-Z0-9-]+$/, "Invalid verification code format")
}).strict();

export const AdminMfaLoginChallengeSchema = z.object({
  mfaChallengeToken: z.string().min(20).max(1024),
  totpCode: z.string().min(6).max(16).regex(/^[a-zA-Z0-9-]+$/, "Invalid verification code format")
}).strict();

export const AdminMfaDisableSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  totpCode: z.string().min(6).max(16).regex(/^[a-zA-Z0-9-]+$/, "Invalid verification code format")
}).strict();

/**
 * Strict Owner Accommodation Details & Photo Gallery Update Schema
 */
const SAFE_IMAGE_REF_REGEX = /^(\/(?:images|api\/accommodations\/media)\/[a-zA-Z0-9._/-]+|https:\/\/[^\s<>'"]+)$/;

export const AccommodationUpdateSchema = z.object({
  description: z
    .string()
    .trim()
    .min(5, "Description must be at least 5 characters")
    .max(1500, "Description cannot exceed 1500 characters")
    .refine((val) => !/[<>]/.test(val), { message: "Description cannot contain HTML tags" })
    .optional(),
  amenities: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(80)
        .refine((val) => !/[<>]/.test(val), { message: "Amenities cannot contain HTML tags" })
    )
    .max(25, "Maximum 25 amenities supported")
    .optional(),
  coverImage: z
    .string()
    .trim()
    .max(500)
    .refine((val) => val === '' || SAFE_IMAGE_REF_REGEX.test(val), {
      message: "Cover image must be a verified uploaded media path or HTTPS URL"
    })
    .optional(),
  images: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(500)
        .refine((val) => SAFE_IMAGE_REF_REGEX.test(val), {
          message: "Gallery image must be a verified uploaded media path or HTTPS URL"
        })
    )
    .max(15, "Maximum 15 gallery images supported per unit")
    .optional(),
  bathroomType: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .refine((val) => !/[<>]/.test(val), { message: "Bathroom type cannot contain HTML tags" })
    .optional(),
  pricePerDay: z.number().int().min(100).max(100000).optional(),
  active: z.boolean().optional()
}).strict();

/**
 * Strict Owner Persistent Room Photo Upload Schema (validated base64 image payload)
 */
export const RoomImageUploadSchema = z.object({
  filename: z
    .string()
    .trim()
    .min(1)
    .max(140)
    .regex(/^[a-zA-Z0-9._\-\s]+$/, "Filename contains unsupported characters"),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  dataBase64: z
    .string()
    .min(32, "Image payload is empty")
    .max(6_500_000, "Image exceeds 4.5MB limit")
    .regex(/^[A-Za-z0-9+/=]+$/, "Invalid base64 image encoding")
}).strict();
