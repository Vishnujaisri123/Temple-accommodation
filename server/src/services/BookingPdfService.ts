import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { IBooking } from '../models/Booking';
import { Settings } from '../models/Settings';
import {
  getProductionHttpsOrigin,
  PROPERTY_ADDRESS,
  PROPERTY_CONTACT_PHONES,
  PROPERTY_DISPLAY_NAME,
  PROPERTY_WHATSAPP
} from '../config/propertyContacts';
import { getPrasadamInclusionText, PRASADAM_HEADING } from '../utils/accommodationOrder';

const formatIstTimestamp = (dateInput: Date | string | undefined): string => {
  if (!dateInput) return 'N/A';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return 'N/A';
  return (
    d.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }) + ' IST'
  );
};

const resolveVdrLogoBuffer = (): Buffer | null => {
  const candidates = [
    path.resolve(__dirname, '../../../apps/web/public/favicon-192x192.png'),
    path.resolve(__dirname, '../../../dist/favicon-192x192.png'),
    path.resolve(process.cwd(), 'apps/web/public/favicon-192x192.png')
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return fs.readFileSync(p);
    }
  }
  return null;
};

export const ensureBookingVerificationToken = async (booking: IBooking): Promise<string> => {
  if (booking.verificationToken && /^[A-Za-z0-9_-]{20,128}$/.test(booking.verificationToken)) {
    return booking.verificationToken;
  }
  const freshToken = crypto.randomBytes(24).toString('base64url');
  booking.verificationToken = freshToken;
  await booking.save();
  return freshToken;
};

export const buildQrVerificationUrl = (verificationToken: string): string =>
  `${getProductionHttpsOrigin()}/verify/${encodeURIComponent(verificationToken)}`;

export class BookingPdfService {
  /**
   * Generates an official confirmation voucher PDF strictly from a saved,
   * payment-verified & owner-confirmed booking. Never embeds guest PII inside
   * the scannable QR code URL or payload.
   */
  static async generateConfirmedVoucherPdf(
    booking: IBooking
  ): Promise<{ buffer: Buffer; filename: string; verifyUrl: string }> {
    const verificationToken = await ensureBookingVerificationToken(booking);
    const verifyUrl = buildQrVerificationUrl(verificationToken);

    const qrPngBuffer = await QRCode.toBuffer(verifyUrl, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 240,
      color: {
        dark: '#262521',
        light: '#FFFFFF'
      }
    });

    const settings = await Settings.findOne().lean();
    const logoBuffer = resolveVdrLogoBuffer();

    const accObj =
      booking.accommodationId && typeof booking.accommodationId === 'object'
        ? (booking.accommodationId as unknown as { name?: string; type?: string })
        : { type: booking.accommodationType };

    const bedNumbers = Array.isArray(booking.bedIds)
      ? booking.bedIds
          .map((b: any) => (b && typeof b === 'object' && b.bedNumber ? b.bedNumber : null))
          .filter((n): n is number => typeof n === 'number')
          .sort((a, b) => a - b)
      : [];

    const unitDisplayName =
      booking.accommodationType === 'HALL'
        ? `${accObj?.name || 'Devotee Community Hall'}${
            bedNumbers.length > 0 ? ` (Bed #${bedNumbers.join(', #')})` : ''
          }`
        : accObj?.name || 'Private Suite';

    const bedCountForPrasadam =
      booking.accommodationType === 'HALL' ? Math.max(1, bedNumbers.length || booking.bedIds?.length || 1) : 1;
    const prasadam = getPrasadamInclusionText(accObj, bedCountForPrasadam);

    const propertyAddress = settings?.address || PROPERTY_ADDRESS;
    const contactPhonesDisplay = PROPERTY_CONTACT_PHONES.map((p) => p.display).join('  |  ');

    const pdfBuffer = await new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 42,
        info: {
          Title: `Booking Confirmation ${booking.bookingId}`,
          Author: PROPERTY_DISPLAY_NAME,
          Subject: 'Confirmed Sanctuary Reservation Voucher'
        }
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
      const startX = doc.page.margins.left;

      // Top Header Banner
      doc.rect(startX, 38, pageWidth, 86).fill('#1A1715');
      if (logoBuffer) {
        doc.image(logoBuffer, startX + 16, 49, { width: 64, height: 64 });
      }

      const textX = logoBuffer ? startX + 94 : startX + 20;
      doc
        .fillColor('#E2B857')
        .font('Helvetica-Bold')
        .fontSize(10)
        .text('VDR — VENKATA DURGA ROOMS', textX, 52, { characterSpacing: 1.5 });
      doc
        .fillColor('#F7F4ED')
        .font('Helvetica-Bold')
        .fontSize(19)
        .text('Confirmed Booking Voucher', textX, 68);
      doc
        .fillColor('#E8DFD0')
        .font('Helvetica')
        .fontSize(9.5)
        .text('200m from Sri Venkateswara Swamy Temple, Vadapalli (AP)', textX, 94);

      // Reference & Status Strip
      let y = 142;
      doc.rect(startX, y, pageWidth, 64).fillAndStroke('#F7F4ED', '#D8CCB8');

      doc
        .fillColor('#68635B')
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text('BOOKING REFERENCE ID', startX + 16, y + 12);
      doc
        .fillColor('#262521')
        .font('Helvetica-Bold')
        .fontSize(16)
        .text(booking.bookingId, startX + 16, y + 26);

      doc
        .fillColor('#68635B')
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text('CONFIRMATION STATUS', startX + 225, y + 12);
      doc
        .fillColor('#15803D')
        .font('Helvetica-Bold')
        .fontSize(12)
        .text('CONFIRMED (Owner Approved)', startX + 225, y + 27);

      doc
        .fillColor('#68635B')
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text('PAYMENT STATUS', startX + 410, y + 12);
      doc
        .fillColor('#15803D')
        .font('Helvetica-Bold')
        .fontSize(12)
        .text(`${booking.paymentStatus} (INR)`, startX + 410, y + 27);

      y += 82;

      // Stay & Guest Details + Scannable QR Side-by-Side
      const leftColW = pageWidth - 175;
      const qrBoxX = startX + leftColW + 15;
      const qrBoxW = 160;

      doc.rect(startX, y, leftColW, 255).fillAndStroke('#FFFFFF', '#E8DFD0');
      doc
        .fillColor('#49382B')
        .font('Helvetica-Bold')
        .fontSize(11)
        .text('Reservation Details', startX + 16, y + 14);

      const rows: Array<[string, string]> = [
        ['Primary Guest', booking.customerName],
        [
          'Guests',
          `${booking.adults} Adult${booking.adults === 1 ? '' : 's'}${
            booking.children > 0
              ? `, ${booking.children} Child${booking.children === 1 ? '' : 'ren'} (<15)`
              : ''
          }`
        ],
        ['Room / Bed Allocation', unitDisplayName],
        ['Check-In (IST)', formatIstTimestamp(booking.checkIn)],
        ['Check-Out (IST)', formatIstTimestamp(booking.checkOut)],
        ['Tariff Breakdown', `Base Rs. ${booking.baseAmount} + GST Rs. ${booking.gstAmount || 0}`],
        ['Total Paid', `Rs. ${booking.totalAmount.toLocaleString('en-IN')} INR`],
        ['Confirmed At', formatIstTimestamp(booking.confirmedAt || booking.paymentVerifiedAt)]
      ];

      let rowY = y + 40;
      for (const [label, value] of rows) {
        doc
          .fillColor('#68635B')
          .font('Helvetica-Bold')
          .fontSize(9)
          .text(label, startX + 16, rowY, { width: 112 });
        doc
          .fillColor('#262521')
          .font('Helvetica')
          .fontSize(9.5)
          .text(value, startX + 132, rowY, { width: leftColW - 146 });
        rowY += 25;
      }

      // Scannable QR Box (Contains ONLY HTTPS verification URL with unguessable token)
      doc.rect(qrBoxX, y, qrBoxW, 255).fillAndStroke('#FAF8F5', '#D8CCB8');
      doc
        .fillColor('#49382B')
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .text('LIVE QR VERIFICATION', qrBoxX + 12, y + 14, { width: qrBoxW - 24, align: 'center' });

      doc.image(qrPngBuffer, qrBoxX + 20, y + 36, { width: 120, height: 120 });

      doc
        .fillColor('#262521')
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text('Scan at Check-In Desk', qrBoxX + 12, y + 168, {
          width: qrBoxW - 24,
          align: 'center'
        });
      doc
        .fillColor('#68635B')
        .font('Helvetica')
        .fontSize(8)
        .text(
          'Reads live server reservation validity. Contains no personal guest data inside the QR payload.',
          qrBoxX + 12,
          y + 184,
          { width: qrBoxW - 24, align: 'center', lineGap: 2 }
        );

      y += 274;

      // VDR Black-and-Gold Free Prasadam Box with Custom Icons
      const prasadamRows = prasadam.stayRows;
      const prasadamBoxH = prasadamRows.length > 1 ? 72 : 56;
      doc.rect(startX, y, pageWidth, prasadamBoxH).fillAndStroke('#161310', '#C59B43');
      doc.rect(startX, y, 4, prasadamBoxH).fill('#E2B857');
      doc
        .fillColor('#E2B857')
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .text(PRASADAM_HEADING, startX + 16, y + 10);

      let pRowY = y + 30;
      for (const pRow of prasadamRows) {
        const iconX = startX + 22;
        const iconY = pRowY + 5;
        if (pRow.icon === 'laddu') {
          doc.circle(iconX, iconY, 4.5).fillAndStroke('#E2A93B', '#FCE08B');
          doc.circle(iconX - 1.3, iconY - 1.3, 0.9).fill('#FFF2BE');
        } else {
          doc.roundedRect(iconX - 5, iconY - 4.5, 10, 9, 1.5).fillAndStroke('#3E6B38', '#E2B857');
          doc.moveTo(iconX - 4, iconY).lineTo(iconX + 4, iconY).lineWidth(0.9).stroke('#E2B857');
        }
        doc
          .fillColor('#E2B857')
          .font('Helvetica-Bold')
          .fontSize(10)
          .text(pRow.quantityLabel, startX + 34, pRowY, { continued: true })
          .fillColor('#F7F4ED')
          .font('Helvetica')
          .text(pRow.textAfterQuantity);
        pRowY += 18;
      }

      y += prasadamBoxH + 14;

      // Sanctuary Guidelines & Unified Contact Footer Box
      doc.rect(startX, y, pageWidth, 128).fillAndStroke('#F7F4ED', '#E8DFD0');
      doc
        .fillColor('#49382B')
        .font('Helvetica-Bold')
        .fontSize(10)
        .text('Property Contact & Check-In Guidance', startX + 16, y + 12);
      doc
        .fillColor('#262521')
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .text(`Call for Directions / Desk:  ${contactPhonesDisplay}`, startX + 16, y + 32);
      doc
        .fillColor('#15803D')
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .text(`WhatsApp Concierge:  ${PROPERTY_WHATSAPP.display}`, startX + 16, y + 48);
      doc
        .fillColor('#49382B')
        .font('Helvetica')
        .fontSize(8.8)
        .text(`Address: ${propertyAddress}`, startX + 16, y + 66, {
          width: pageWidth - 32
        });
      doc
        .fillColor('#68635B')
        .font('Helvetica')
        .fontSize(8.5)
        .text(
          'Policy Reminder: Please carry original Government Photo ID for all adult guests. Once confirmed by the owner, bookings cannot be cancelled, transferred, or refunded.',
          startX + 16,
          y + 92,
          { width: pageWidth - 32 }
        );

      doc.end();
    });

    return {
      buffer: pdfBuffer,
      filename: `VDR-Booking-${booking.bookingId}.pdf`,
      verifyUrl
    };
  }
}
