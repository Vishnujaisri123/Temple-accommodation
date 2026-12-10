import { API_BASE } from './api';

export interface DownloadBookingPdfOptions {
  bookingId: string;
  token?: string;
  phone?: string;
  authHeaders?: Record<string, string>;
}

/**
 * Downloads a verified & owner-confirmed booking PDF voucher directly
 * from the server using guest ownership credentials or owner session auth.
 */
export const downloadBookingPdf = async ({
  bookingId,
  token,
  phone,
  authHeaders
}: DownloadBookingPdfOptions): Promise<void> => {
  const cleanId = bookingId.trim();
  const cleanPhone = (phone || '').replace(/\D/g, '');

  const query = new URLSearchParams();
  if (token) query.set('token', token);
  if (cleanPhone.length >= 10) query.set('phone', cleanPhone);

  const headers: Record<string, string> = { ...(authHeaders || {}) };
  if (token) headers['X-Booking-Token'] = token;
  if (cleanPhone.length >= 10) headers['X-Booking-Phone'] = cleanPhone;

  const qs = query.toString();
  const url = `${API_BASE}/bookings/${encodeURIComponent(cleanId)}/pdf${qs ? `?${qs}` : ''}`;

  const res = await fetch(url, {
    method: 'GET',
    headers,
    credentials: 'include'
  });

  if (!res.ok) {
    let errMsg = 'Unable to download confirmed booking PDF.';
    try {
      const json = await res.json();
      if (json?.message) errMsg = json.message;
    } catch {
      // Ignore non-JSON error payloads
    }
    throw new Error(errMsg);
  }

  const blob = await res.blob();
  const blobUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = `VDR-Booking-${cleanId}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => window.URL.revokeObjectURL(blobUrl), 1500);
};
