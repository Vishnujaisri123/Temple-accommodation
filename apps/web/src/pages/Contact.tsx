import React from 'react';
import { Link } from 'react-router-dom';
import { MapPin, MessageCircle, Phone } from 'lucide-react';
import { usePropertyInfo } from '../hooks/usePropertyInfo';
import { getWhatsappUrl } from '../config/siteConfig';
import { SiteFooter } from '../components/common/SiteFooter';

const Contact: React.FC = () => {
  const propertyInfo = usePropertyInfo();

  return (
    <div className="vdr-ed-scope" style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', overflowX: 'clip' }}>
      <section className="vdr-ed-page animate-fade-in">
        <div className="vdr-ed-page-header">
          <span className="vdr-ed-eyebrow">Pilgrim Concierge</span>
          <h1>Contact &amp; Location</h1>
          <p>
            Reach Venkata Durga Rooms (VDR) management directly for route assistance, Sri Venkateswara Swamy Temple darshan timings, or Vadapalli accommodation availability.
          </p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1.75rem' }}>
          {/* Contact Details Card */}
          <div className="vdr-ed-panel">
            <span className="vdr-ed-eyebrow">Direct Assistance</span>
            <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.7rem', color: 'var(--vdr-brown)', margin: '0.45rem 0 1.4rem', fontWeight: 500 }}>
              Contact Us &amp; Call for Directions
            </h2>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', fontSize: '0.92rem', color: 'var(--vdr-ink)' }}>
              <div>
                <strong style={{ color: 'var(--vdr-brown)' }}>Call for Directions / Desk Support (6:00 AM – 9:30 PM IST daily)</strong>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', marginTop: '0.7rem' }}>
                  {propertyInfo.phones.map((ph) => (
                    <a
                      key={ph.e164}
                      href={ph.telHref}
                      className="vdr-btn"
                      style={{ justifyContent: 'space-between' }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                        <Phone size={15} aria-hidden="true" />
                        Call for directions
                      </span>
                      <span>{ph.display}</span>
                    </a>
                  ))}
                </div>
              </div>

              <div>
                <strong style={{ color: 'var(--vdr-brown)' }}>WhatsApp Messaging ({propertyInfo.whatsappDisplay})</strong>
                <div style={{ marginTop: '0.55rem', marginBottom: '0.35rem' }}>
                  <a
                    href={getWhatsappUrl('Namaste, I would like to inquire about Venkata Durga Rooms (VDR), Vadapalli.')}
                    target="_blank"
                    rel="noreferrer"
                    className="vdr-btn vdr-btn--gold"
                    style={{ width: '100%' }}
                  >
                    <MessageCircle size={15} aria-hidden="true" />
                    Chat on WhatsApp ({propertyInfo.whatsappDisplay})
                  </a>
                </div>
                <small style={{ color: 'var(--vdr-muted)', fontSize: '0.8rem' }}>
                  Quick WhatsApp support for arrival check-ins and room questions
                </small>
              </div>

              <div style={{ borderTop: '1px solid var(--vdr-sand)', paddingTop: '1.1rem' }}>
                <strong style={{ color: 'var(--vdr-brown)' }}>Physical Address</strong>
                <address style={{ fontStyle: 'normal', color: 'var(--vdr-muted)', marginTop: '0.3rem', lineHeight: 1.65 }}>
                  {propertyInfo.propertyName}
                  <br />
                  {propertyInfo.address}
                </address>
              </div>
            </div>
          </div>

          {/* Temple & Proximity Information Card */}
          <div className="vdr-ed-panel">
            <span className="vdr-ed-eyebrow">Shrine Proximity</span>
            <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.7rem', color: 'var(--vdr-brown)', margin: '0.45rem 0 1.4rem', fontWeight: 500 }}>
              Vadapalli Temple Guidance
            </h2>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', fontSize: '0.9rem', color: 'var(--vdr-muted)', lineHeight: 1.65 }}>
              <p style={{ margin: 0 }}>
                Venkata Durga Rooms (VDR) is situated <strong style={{ color: 'var(--vdr-brown)' }}>200 meters</strong> from the main Sri Venkateswara Swamy Temple (Chinna Tirupathi) complex. Guests walk to the sanctum in under 3 minutes without local transport.
              </p>

              <div style={{ backgroundColor: 'var(--vdr-ivory)', padding: '1.15rem 1.3rem', borderRadius: '18px', border: '1px solid var(--vdr-sand)' }}>
                <div style={{ fontWeight: 600, color: 'var(--vdr-brown)', marginBottom: '0.45rem' }}>Temple Darshan Highlights</div>
                <div>• Suprabhata Seva: 5:00 AM – 6:00 AM IST</div>
                <div>• Sarva Darshanam: 6:00 AM – 1:00 PM &amp; 4:00 PM – 8:30 PM IST</div>
                <div>• Seven Pradakshinas: Traditional vow circumambulation along the outer sanctum</div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '0.5rem' }}>
                <a
                  href={propertyInfo.mapUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="vdr-btn vdr-btn--secondary"
                  style={{ width: '100%' }}
                >
                  <MapPin size={15} aria-hidden="true" />
                  Open Pin in Google Maps
                </a>
                <Link to="/rooms" className="vdr-btn" style={{ width: '100%' }}>
                  Explore rooms
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
};

export default Contact;
