import { z } from 'zod';

const IN_10_DIGIT_RE = /^[6-9][0-9]{9}$/;
const IN_E164_RE = /^\+91[6-9][0-9]{9}$/;
const INTL_E164_RE = /^\+[1-9][0-9]{9,14}$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Strip formatting characters (spaces, dashes, parentheses, dots). */
export function stripPhoneFormatting(raw: string): string {
  return raw.trim().replace(/[\s\-().]+/g, '');
}

/** Validate and normalize a phone number to E.164 format (e.g. +919876543210). */
export function normalizePhone(raw: string): string | null {
  const cleaned = stripPhoneFormatting(raw);
  if (!cleaned) return null;
  if (IN_10_DIGIT_RE.test(cleaned)) return `+91${cleaned}`;
  if (cleaned.startsWith('+91')) {
    return IN_E164_RE.test(cleaned) ? cleaned : null;
  }
  return INTL_E164_RE.test(cleaned) ? cleaned : null;
}

export const PHONE_ERROR_MESSAGE =
  'Enter a valid 10-digit Indian mobile number (e.g. 9876543210) or international format (+919876543210)';

export const nameSchema = z
  .string()
  .trim()
  .min(1, 'Name is required')
  .max(80, 'Name must be 80 characters or fewer');

export const phoneSchema = z
  .string()
  .trim()
  .min(1, 'Phone number is required')
  .refine((v) => normalizePhone(v) !== null, PHONE_ERROR_MESSAGE)
  .transform((v) => normalizePhone(v)!);

export const optionalPhoneSchema = z
  .string()
  .trim()
  .optional()
  .refine((v) => !v || normalizePhone(v) !== null, PHONE_ERROR_MESSAGE);

export const emailSchema = z
  .string()
  .trim()
  .min(1, 'Email is required')
  .max(254, 'Email is too long')
  .refine((v) => EMAIL_RE.test(v), 'Enter a valid email address')
  .transform((v) => v.toLowerCase());

export const optionalEmailSchema = z
  .string()
  .trim()
  .optional()
  .refine((v) => !v || (v.length <= 254 && EMAIL_RE.test(v)), 'Enter a valid email address');

export const ridingSpeedSchema = z.coerce
  .number({ invalid_type_error: 'Enter a valid speed' })
  .int('Speed must be a whole number')
  .min(5, 'Speed must be at least 5 km/h')
  .max(80, 'Speed must be 80 km/h or less');

export const latitudeSchema = z.coerce
  .number({ invalid_type_error: 'Enter a valid latitude' })
  .min(-90, 'Latitude must be between -90 and 90')
  .max(90, 'Latitude must be between -90 and 90');

export const longitudeSchema = z.coerce
  .number({ invalid_type_error: 'Enter a valid longitude' })
  .min(-180, 'Longitude must be between -180 and 180')
  .max(180, 'Longitude must be between -180 and 180');

export const pinSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{4,6}$/, 'Enter a 4 to 6 digit numeric PIN');

export const optionalPinSchema = z
  .string()
  .trim()
  .optional()
  .refine((v) => !v || /^[0-9]{4,6}$/.test(v), 'Enter a 4 to 6 digit numeric PIN');
