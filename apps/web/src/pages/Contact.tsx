import React from 'react';
import { Link } from 'react-router-dom';
import { usePropertyInfo } from '../hooks/usePropertyInfo';
import { getWhatsappUrl } from '../config/siteConfig';

const Contact: React.FC = () => {
  const propertyInfo = usePropertyInfo();

  return (
    <section className="animate-fade-in" style={{ padding: '5rem 1.5rem 6rem 1.5rem', maxWidth: '1160px', margin: '0 auto' }}>
      <div style={{ textAlign: 'center', marginBottom: '4.5rem' }}>
        <span className="editorial-eyebrow">Pilgrim Concierge</span>
        <h1 style={{ fontSize: 'clamp(2.4rem, 4vw, 3.2rem)', color: 'var(--color-primary)', margin: '0.4rem 0 1rem 0', fontWeight: 500 }}>
          Contact &amp; Location
        </h1>
        <div className="luxury-divider"><span>❖</span></div>
        <p style={{ fontSize: '1.05rem', color: 'var(--text-muted)', maxWidth: '640px', margin: '0 auto', lineHeight: 1.7, fontWeight: 300 }}>
          Reach Venkata Durga Rooms (VDR) management directly for route assistance, Sri Venkateswara Swamy Temple darshan timings, or Vadapalli accommodation availability.
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '2.5rem' }}>
        {/* Contact Details Card */}
        <div className="card" style={{ padding: '2.5rem', backgroundColor: '#FFFFFF' }}>
          <span className="editorial-eyebrow">Direct Assistance</span>
          <h2 style={{ fontSize: '1.5rem', color: 'var(--color-primary)', margin: '0.4rem 0 1.5rem 0', fontWeight: 500 }}>
            Contact Us &amp; Call for Directions
          </h2>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', fontSize: '0.92rem', color: 'var(--text-main)' }}>
            <div>
              <strong>Call for Directions / Desk Support (6:00 AM – 9:30 PM IST daily)</strong>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginTop: '0.65rem' }}>
                {propertyInfo.phones.map((ph) => (
                  <a
                    key={ph.e164}
                    href={ph.telHref}
                    className="btn btn-primary"
                    style={{ fontSize: '0.84rem', padding: '0.65rem 1.2rem', justifyContent: 'space-between' }}
                  >
                    <span>Call for directions</span>
                    <span>{ph.display}</span>
                  </a>
                ))}
              </div>
            </div>

            <div>
              <strong>WhatsApp Messaging ({propertyInfo.whatsappDisplay})</strong>
              <div style={{ marginTop: '0.45rem', marginBottom: '0.3rem' }}>
                <a
                  href={getWhatsappUrl('Namaste, I would like to inquire about Venkata Durga Rooms (VDR), Vadapalli.')}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-secondary"
                  style={{ color: 'var(--status-confirmed)', borderColor: 'rgba(74, 107, 82, 0.45)', fontWeight: 600 }}
                >
                  Chat on WhatsApp ({propertyInfo.whatsappDisplay}) →
                </a>
              </div>
              <small style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>
                Quick WhatsApp support for arrival check-ins and room questions
              </small>
            </div>

            <div>
              <strong>Physical Address</strong>
              <address style={{ fontStyle: 'normal', color: 'var(--text-muted)', marginTop: '0.25rem', lineHeight: 1.65 }}>
                {propertyInfo.propertyName}<br />
                {propertyInfo.address}
              </address>
            </div>
          </div>
        </div>

        {/* Temple & Proximity Information Card */}
        <div className="card" style={{ padding: '2.5rem', backgroundColor: '#FFFFFF' }}>
          <span className="editorial-eyebrow">Shrine Proximity</span>
          <h2 style={{ fontSize: '1.5rem', color: 'var(--color-primary)', margin: '0.4rem 0 1.5rem 0', fontWeight: 500 }}>
            Vadapalli Temple Guidance
          </h2>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', fontSize: '0.88rem', color: 'var(--text-muted)', lineHeight: 1.65 }}>
            <p style={{ margin: 0 }}>
              Venkata Durga Rooms (VDR) is situated <strong>200 meters</strong> from the main Sri Venkateswara Swamy Temple (Chinna Tirupathi) complex. Guests walk to the sanctum in under 3 minutes without local transport.
            </p>

            <div style={{ backgroundColor: 'var(--bg-sandstone-light)', padding: '1rem 1.25rem', borderRadius: 'var(--radius-sm)' }}>
              <div style={{ fontWeight: 600, color: 'var(--color-primary)', marginBottom: '0.35rem' }}>Temple Darshan Highlights</div>
              <div>• Suprabhata Seva: 5:00 AM – 6:00 AM IST</div>
              <div>• Sarva Darshanam: 6:00 AM – 1:00 PM &amp; 4:00 PM – 8:30 PM IST</div>
              <div>• Seven Pradakshinas: Traditional vow circumambulation along the outer sanctum</div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '0.5rem' }}>
              <a
                href={propertyInfo.mapUrl}
                target="_blank"
                rel="noreferrer"
                className="btn btn-secondary"
                style={{ width: '100%' }}
              >
                Open Pin in Google Maps
              </a>
              <Link
                to="/rooms"
                className="btn btn-primary"
                style={{ width: '100%' }}
              >
                Explore Vadapalli Rooms
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default Contact;
