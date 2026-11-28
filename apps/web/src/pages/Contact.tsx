import React from 'react';

const Contact: React.FC = () => {
  return (
    <section className="animate-fade-in" style={{ padding: '5rem 1.5rem 6rem 1.5rem', maxWidth: '1160px', margin: '0 auto' }}>
      <div style={{ textAlign: 'center', marginBottom: '4.5rem' }}>
        <span className="editorial-eyebrow">Pilgrim Concierge</span>
        <h1 style={{ fontSize: 'clamp(2.4rem, 4vw, 3.2rem)', color: 'var(--color-primary)', margin: '0.4rem 0 1rem 0', fontWeight: 500 }}>
          Contact & Location
        </h1>
        <div className="luxury-divider"><span>❖</span></div>
        <p style={{ fontSize: '1.05rem', color: 'var(--text-muted)', maxWidth: '620px', margin: '0 auto', lineHeight: 1.7, fontWeight: 300 }}>
          Our property management is dedicated to assisting devotees with slot reservations, route directions, and temple darshan queries.
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '2.5rem' }}>
        
        {/* Contact Details Card */}
        <div className="card" style={{ padding: '2.5rem', backgroundColor: '#FFFFFF' }}>
          <span className="editorial-eyebrow">Direct Assistance</span>
          <h2 style={{ fontSize: '1.5rem', color: 'var(--color-primary)', margin: '0.4rem 0 1.5rem 0', fontWeight: 500 }}>
            Property Management
          </h2>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', fontSize: '0.92rem', color: 'var(--text-main)' }}>
            <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-start' }}>
              <div style={{ fontSize: '1.25rem', color: 'var(--color-secondary)' }}>📞</div>
              <div>
                <strong>Direct Mobile</strong>
                <div style={{ color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                  <a href="tel:918555085539" style={{ color: 'var(--color-primary)', fontWeight: 600 }}>+91 85550 85539</a>
                </div>
                <small style={{ color: 'var(--text-light)', fontSize: '0.78rem' }}>Available 6:00 AM – 9:30 PM IST daily</small>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-start' }}>
              <div style={{ fontSize: '1.25rem', color: 'var(--color-secondary)' }}>💬</div>
              <div>
                <strong>WhatsApp Messaging</strong>
                <div style={{ marginTop: '0.2rem' }}>
                  <a
                    href="https://wa.me/918555085539?text=Namaste,%20I%20would%20like%20to%20inquire%20about%20Vadapalli%20Temple%20Accommodation."
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: '#15803D', fontWeight: 600 }}
                  >
                    Chat on WhatsApp →
                  </a>
                </div>
                <small style={{ color: 'var(--text-light)', fontSize: '0.78rem' }}>Instant response for booking status & arrivals</small>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-start' }}>
              <div style={{ fontSize: '1.25rem', color: 'var(--color-secondary)' }}>📍</div>
              <div>
                <strong>Physical Address</strong>
                <div style={{ color: 'var(--text-muted)', marginTop: '0.2rem', lineHeight: 1.6 }}>
                  Sri Venkateswara Swamy Sannidhi<br />
                  Temple Car Street, Vadapalli<br />
                  Dr. B.R. Ambedkar Konaseema District<br />
                  Andhra Pradesh 533237
                </div>
              </div>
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
              The accommodation is situated <strong>200 meters</strong> from the main temple complex (Chinna Tirupathi). Devotees can comfortably walk to the shrine without hiring local transportation.
            </p>

            <div style={{ backgroundColor: 'var(--bg-sandstone-light)', padding: '1rem 1.25rem', borderRadius: 'var(--radius-sm)' }}>
              <div style={{ fontWeight: 600, color: 'var(--color-primary)', marginBottom: '0.35rem' }}>🛕 Temple Darshan Highlights</div>
              <div>• Suprabhata Seva: 5:00 AM – 6:00 AM</div>
              <div>• Sarva Darshanam: 6:00 AM – 1:00 PM & 4:00 PM – 8:30 PM</div>
              <div>• Seven Pradakshinas: Traditional vow practice along the outer sanctum</div>
            </div>

            <div style={{ marginTop: '0.5rem' }}>
              <a
                href="https://maps.google.com/?q=Vadapalli+Venkateswara+Swamy+Temple"
                target="_blank"
                rel="noreferrer"
                className="btn btn-secondary"
                style={{ width: '100%' }}
              >
                🗺️ Navigate via Google Maps
              </a>
            </div>
          </div>
        </div>

      </div>
    </section>
  );
};

export default Contact;
