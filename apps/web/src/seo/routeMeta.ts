import { DEFAULT_ACCOMMODATIONS } from '../data/accommodations';
import {
  getCanonicalOrigin,
  PROPERTY_CONTACT_PHONES,
  PROPERTY_PHONE_E164
} from '../config/siteConfig';

export const SITE_NAME_BRAND = 'VDR — Venkata Durga Rooms';

export interface RouteSeoMetadata {
  title: string;
  description: string;
  canonicalPath: string;
  noindex: boolean;
  structuredData?: Record<string, unknown>[];
}

export const buildLodgingStructuredData = (origin: string): Record<string, unknown>[] => {
  const room1 = DEFAULT_ACCOMMODATIONS[0];
  const room2 = DEFAULT_ACCOMMODATIONS[1];
  const room3 = DEFAULT_ACCOMMODATIONS[2];
  const hall = DEFAULT_ACCOMMODATIONS[3];

  return [
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      '@id': `${origin}/#website`,
      url: `${origin}/`,
      name: 'Venkata Durga Rooms',
      alternateName: ['VDR', 'VDR — Venkata Durga Rooms', 'Vadapalli Temple Accommodation']
    },
    {
      '@context': 'https://schema.org',
      '@type': 'LodgingBusiness',
      '@id': `${origin}/#lodging`,
      name: 'Venkata Durga Rooms (VDR)',
      alternateName: 'VDR — Vadapalli Temple Accommodation',
      description:
        'Venkata Durga Rooms (VDR) offers peaceful Vadapalli temple accommodation 200 meters from Sri Venkateswara Swamy Temple, Andhra Pradesh. Includes 3 private rooms (Room 1 and Room 2 at ₹1,000 per 12h, Room 3 Mini at ₹700 per 12h) and a 5-bed Devotee Community Hall (₹300 per bed per 12h).',
      url: `${origin}/`,
      logo: `${origin}/favicon-512x512.png`,
      image: [
        `${origin}/images/rooms/room-1-1200.webp`,
        `${origin}/images/rooms/room-2-1200.webp`,
        `${origin}/images/rooms/room-3-1200.webp`,
        `${origin}/images/rooms/hall-1200.webp`,
        `${origin}/favicon-512x512.png`
      ],
      telephone: PROPERTY_PHONE_E164,
      priceRange: '₹300 - ₹1,000',
      currenciesAccepted: 'INR',
      address: {
        '@type': 'PostalAddress',
        streetAddress: 'Temple Car Street, 200m from Sri Venkateswara Swamy Temple',
        addressLocality: 'Vadapalli',
        addressRegion: 'Andhra Pradesh',
        postalCode: '533237',
        addressCountry: 'IN'
      },
      amenityFeature: [
        { '@type': 'LocationFeatureSpecification', name: 'Hot Water Geyser', value: true },
        { '@type': 'LocationFeatureSpecification', name: 'Ceiling Fans & Clean Linen', value: true },
        { '@type': 'LocationFeatureSpecification', name: 'Purified RO Drinking Water', value: true },
        { '@type': 'LocationFeatureSpecification', name: '200m Walking Distance to Temple', value: true }
      ],
      containsPlace: [
        {
          '@type': 'HotelRoom',
          name: room1.name,
          description: room1.description,
          occupancy: {
            '@type': 'QuantitativeValue',
            maxValue: room1.capacity.adults + room1.capacity.children,
            unitText: 'guests (max 2 adults and 2 children under 15)'
          },
          offers: {
            '@type': 'Offer',
            price: room1.pricePerDay,
            priceCurrency: 'INR',
            url: `${origin}/book/room-1`
          }
        },
        {
          '@type': 'HotelRoom',
          name: room2.name,
          description: room2.description,
          occupancy: {
            '@type': 'QuantitativeValue',
            maxValue: room2.capacity.adults + room2.capacity.children,
            unitText: 'guests (max 2 adults and 2 children under 15)'
          },
          offers: {
            '@type': 'Offer',
            price: room2.pricePerDay,
            priceCurrency: 'INR',
            url: `${origin}/book/room-2`
          }
        },
        {
          '@type': 'HotelRoom',
          name: room3.name,
          description: room3.description,
          occupancy: {
            '@type': 'QuantitativeValue',
            maxValue: room3.capacity.adults,
            unitText: 'guests (compact private room for up to 2 adults)'
          },
          offers: {
            '@type': 'Offer',
            price: room3.pricePerDay,
            priceCurrency: 'INR',
            url: `${origin}/book/room-3`
          }
        },
        {
          '@type': 'Room',
          name: hall.name,
          description: hall.description,
          occupancy: {
            '@type': 'QuantitativeValue',
            maxValue: 5,
            unitText: '5 individually bookable single beds'
          },
          offers: {
            '@type': 'Offer',
            price: hall.pricePerDay,
            priceCurrency: 'INR',
            url: `${origin}/book/hall`
          }
        }
      ]
    }
  ];
};

export const getSeoMetadataForPath = (
  pathname: string,
  origin: string = getCanonicalOrigin(),
  forceNoindex: boolean = false
): RouteSeoMetadata => {
  const normalized = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');
  const structuredData = buildLodgingStructuredData(origin);

  if (normalized === '/') {
    return {
      title: 'Vadapalli Temple Accommodation | VDR — Venkata Durga Rooms',
      description:
        'Book Venkata Durga Rooms (VDR) Vadapalli temple accommodation 200 meters from Sri Venkateswara Swamy Temple. Room 1 & Room 2 (₹1,000), Room 3 Mini (₹700), and 5 community hall beds (₹300) per 12-hour slot.',
      canonicalPath: '/',
      noindex: forceNoindex,
      structuredData
    };
  }

  if (normalized === '/rooms') {
    return {
      title: 'Vadapalli Rooms Near Sri Venkateswara Swamy Temple | VDR',
      description:
        'Explore verified Vadapalli rooms at Venkata Durga Rooms (VDR): Room 1 & Room 2 (₹1,000/12h), Room 3 Mini (₹700/12h), and Devotee Community Hall single beds (₹300/12h).',
      canonicalPath: '/rooms',
      noindex: forceNoindex,
      structuredData
    };
  }

  if (normalized.startsWith('/rooms/')) {
    const slug = normalized.replace('/rooms/', '').toLowerCase();
    const isHall = slug.includes('hall');
    const isR3 = slug.includes('room-3') || slug.includes('room3') || slug.includes('mini');
    const isR2 = !isR3 && (slug.includes('room-2') || slug.includes('room2'));
    const unitTitle = isHall
      ? 'Devotee Community Hall (5 Single Beds)'
      : isR3
        ? 'Room 3 (Mini) — Compact Private Room'
        : isR2
          ? 'Room 2 — Private Suite'
          : 'Room 1 — Private Suite';
    const canonicalSlug = isHall ? 'hall' : isR3 ? 'room-3' : isR2 ? 'room-2' : 'room-1';

    return {
      title: `${unitTitle} | VDR — Venkata Durga Rooms Vadapalli`,
      description: `Verified Vadapalli accommodation details for ${unitTitle} at Venkata Durga Rooms (VDR), 200m from Sri Venkateswara Swamy Temple, Vadapalli.`,
      canonicalPath: `/rooms/${canonicalSlug}`,
      noindex: forceNoindex,
      structuredData
    };
  }

  if (normalized === '/contact') {
    return {
      title: 'Contact & Directions | VDR — Venkata Durga Rooms Vadapalli',
      description:
        `Directions, verified phone helplines (${PROPERTY_CONTACT_PHONES.map((p) => p.display).join(' / ')}), WhatsApp concierge (+91 72072 02844), and temple darshan schedule for Venkata Durga Rooms (VDR) near Sri Venkateswara Swamy Temple, Vadapalli.`,
      canonicalPath: '/contact',
      noindex: forceNoindex,
      structuredData
    };
  }

  if (normalized.startsWith('/verify')) {
    return {
      title: 'Reservation Verification | VDR — Venkata Durga Rooms',
      description: 'Verify a confirmed VDR sanctuary reservation pass.',
      canonicalPath: '/verify',
      noindex: true
    };
  }

  if (normalized.startsWith('/reset-password') || normalized.startsWith('/verify-email')) {
    return {
      title: 'Owner Account Security | VDR — Venkata Durga Rooms',
      description: 'Owner portal account verification and password reset.',
      canonicalPath: normalized,
      noindex: true
    };
  }

  if (normalized.startsWith('/book')) {
    return {
      title: 'Reserve Stay | VDR — Venkata Durga Rooms',
      description: 'Complete your Venkata Durga Rooms (VDR) accommodation reservation and secure checkout.',
      canonicalPath: normalized,
      noindex: true
    };
  }

  if (normalized.startsWith('/status')) {
    return {
      title: 'Reservation Status | VDR — Venkata Durga Rooms',
      description: 'Verify your Venkata Durga Rooms (VDR) booking details and arrival schedule.',
      canonicalPath: '/status',
      noindex: true
    };
  }

  if (normalized.startsWith('/payment')) {
    return {
      title: 'Payment Verification | VDR — Venkata Durga Rooms',
      description: 'Reservation payment verification status for Venkata Durga Rooms (VDR).',
      canonicalPath: '/payment/status',
      noindex: true
    };
  }

  if (normalized.startsWith('/admin')) {
    return {
      title: 'Management Portal | VDR — Venkata Durga Rooms',
      description: 'Authorized property management portal.',
      canonicalPath: '/admin',
      noindex: true
    };
  }

  return {
    title: 'Vadapalli Temple Accommodation | VDR — Venkata Durga Rooms',
    description:
      'Venkata Durga Rooms (VDR) Vadapalli temple accommodation 200 meters from Sri Venkateswara Swamy Temple in Konaseema District, Andhra Pradesh.',
    canonicalPath: normalized || '/',
    noindex: forceNoindex
  };
};
