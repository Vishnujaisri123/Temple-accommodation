import React, { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/authContextStore';
import OwnerLoginModal from './OwnerLoginModal';
import {
  getWhatsappUrl,
  PROPERTY_CONTACT_PHONES,
  PROPERTY_WHATSAPP_DISPLAY
} from '../config/siteConfig';

interface NavbarProps {
  onOpenOwnerLogin?: () => void;
}

const Navbar: React.FC<NavbarProps> = () => {
  const location = useLocation();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [dismissedAuthUrlKey, setDismissedAuthUrlKey] = useState<string | null>(null);
  const { isAuthenticated, isDashboardActive, setIsDashboardActive, logout } = useAuth();

  const authUrlKey = `${location.pathname.toLowerCase()}${location.search}`;
  const searchParams = new URLSearchParams(location.search);
  const hasAuthRouteOrToken =
    location.pathname.toLowerCase().startsWith('/reset-password') ||
    location.pathname.toLowerCase().startsWith('/verify-email') ||
    Boolean(searchParams.get('resetToken') || searchParams.get('verifyToken'));
  const effectiveLoginModalOpen =
    isLoginModalOpen || (hasAuthRouteOrToken && dismissedAuthUrlKey !== authUrlKey);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <>
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 50,
          backgroundColor: '#F7F4ED',
          borderBottom: '1px solid var(--border-color)',
          transition: 'background-color var(--transition-normal)'
        }}
      >
        <div
          style={{
            maxWidth: '1360px',
            margin: '0 auto',
            padding: '1.1rem 2rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}
        >
          {/* Logo & Brand Presentation (Circular VDR Temple Gold Medallion + Sculpted VDR Monogram) */}
          <Link
            to="/"
            className="vdr-header-brand"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 'clamp(0.6rem, 1.6vw, 0.95rem)',
              color: 'var(--color-primary)',
              textDecoration: 'none',
              flexShrink: 0,
              marginRight: '1rem',
              minWidth: 0
            }}
          >
            <img
              src="/favicon-192x192.png"
              alt=""
              aria-hidden="true"
              width={46}
              height={46}
              style={{
                width: 'clamp(38px, 8vw, 46px)',
                height: 'clamp(38px, 8vw, 46px)',
                objectFit: 'cover',
                borderRadius: '50%',
                flexShrink: 0,
                border: '1.5px solid #C59B43',
                boxShadow: '0 2px 10px rgba(165, 123, 43, 0.22)',
                backgroundColor: '#0A0908'
              }}
            />
            <div className="vdr-brand-monogram">
              <div className="vdr-brand-letters" aria-hidden="true">
                <span className="vdr-brand-letter">V</span>
                <span className="vdr-brand-gem">❖</span>
                <span className="vdr-brand-letter vdr-brand-letter--center">D</span>
                <span className="vdr-brand-gem">❖</span>
                <span className="vdr-brand-letter">R</span>
              </div>
              <div className="vdr-brand-rule" aria-hidden="true" />
              <div className="vdr-brand-subline">
                శ్రీ వేంకటేశ్వర స్వామి సన్నిధి • వాడపల్లి
              </div>
              <span
                style={{
                  position: 'absolute',
                  width: '1px',
                  height: '1px',
                  padding: 0,
                  margin: '-1px',
                  overflow: 'hidden',
                  clip: 'rect(0, 0, 0, 0)',
                  whiteSpace: 'nowrap',
                  border: 0
                }}
              >
                VDR — Home
              </span>
            </div>
          </Link>

          {/* Desktop Navigation (Generous spacing, quiet typography) */}
          <nav className="hide-on-mobile" style={{ display: 'flex', alignItems: 'center', gap: '2.25rem' }}>
            <Link
              to="/"
              style={{
                color: 'var(--text-muted)',
                fontSize: '0.8rem',
                letterSpacing: '0.12em',
                textTransform: 'uppercase',
                fontWeight: 500,
                transition: 'color var(--transition-fast)'
              }}
            >
              The Sanctuary
            </Link>
            <Link
              to="/rooms"
              style={{
                color: 'var(--text-muted)',
                fontSize: '0.8rem',
                letterSpacing: '0.12em',
                textTransform: 'uppercase',
                fontWeight: 500,
                transition: 'color var(--transition-fast)'
              }}
            >
              Accommodations
            </Link>
            <Link
              to="/#facilities"
              style={{
                color: 'var(--text-muted)',
                fontSize: '0.8rem',
                letterSpacing: '0.12em',
                textTransform: 'uppercase',
                fontWeight: 500,
                transition: 'color var(--transition-fast)'
              }}
            >
              Pilgrim Comfort
            </Link>
            <Link
              to="/#location"
              style={{
                color: 'var(--text-muted)',
                fontSize: '0.8rem',
                letterSpacing: '0.12em',
                textTransform: 'uppercase',
                fontWeight: 500,
                transition: 'color var(--transition-fast)'
              }}
            >
              Location
            </Link>
            <Link
              to="/contact"
              style={{
                color: 'var(--text-muted)',
                fontSize: '0.8rem',
                letterSpacing: '0.12em',
                textTransform: 'uppercase',
                fontWeight: 500,
                transition: 'color var(--transition-fast)'
              }}
            >
              Contact
            </Link>
            <Link
              to="/status"
              style={{
                color: 'var(--text-muted)',
                fontSize: '0.8rem',
                letterSpacing: '0.12em',
                textTransform: 'uppercase',
                fontWeight: 500,
                transition: 'color var(--transition-fast)'
              }}
            >
              Status
            </Link>

            {/* Prominent But Restrained Reservation Button */}
            <Link
              to="/book"
              className="btn btn-primary"
              style={{
                padding: '0.55rem 1.35rem',
                fontSize: '0.76rem',
                letterSpacing: '0.14em'
              }}
            >
              Reserve Stay
            </Link>

            {/* Authenticated Owner Switcher OR Discreet Owner Login */}
            {isAuthenticated ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                <button
                  onClick={() => setIsDashboardActive(!isDashboardActive)}
                  style={{
                    backgroundColor: isDashboardActive ? 'var(--color-primary)' : 'transparent',
                    color: isDashboardActive ? '#F7F4ED' : 'var(--color-primary)',
                    border: '1px solid var(--color-primary)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '0.42rem 0.85rem',
                    fontSize: '0.74rem',
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem'
                  }}
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="3" y="3" width="7" height="7"></rect>
                    <rect x="14" y="3" width="7" height="7"></rect>
                    <rect x="14" y="14" width="7" height="7"></rect>
                    <rect x="3" y="14" width="7" height="7"></rect>
                  </svg>
                  {isDashboardActive ? 'Public Site' : 'Dashboard'}
                </button>
                <button
                  onClick={logout}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-muted)',
                    fontSize: '0.74rem',
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    cursor: 'pointer',
                    padding: '0.35rem'
                  }}
                  title="Logout"
                >
                  Exit
                </button>
              </div>
            ) : (
              <button
                onClick={() => setIsLoginModalOpen(true)}
                style={{
                  background: 'none',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-sm)',
                  color: 'var(--text-muted)',
                  padding: '0.4rem 0.7rem',
                  fontSize: '0.72rem',
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  transition: 'border-color var(--transition-fast)'
                }}
                title="Management login"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                  <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                </svg>
                <span>Owner</span>
              </button>
            )}
          </nav>

          {/* Mobile Menu Toggle Button */}
          <div className="hide-on-desktop">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Link
                to="/book"
                className="btn btn-primary"
                style={{
                  padding: '0.42rem 0.9rem',
                  fontSize: '0.72rem',
                  letterSpacing: '0.08em'
                }}
              >
                Reserve
              </Link>
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                aria-expanded={isMobileMenuOpen}
                aria-label="Toggle navigation menu"
                style={{
                  background: 'none',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-sm)',
                  cursor: 'pointer',
                  color: 'var(--color-primary)',
                  padding: '0.45rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  {isMobileMenuOpen ? (
                    <>
                      <line x1="18" y1="6" x2="6" y2="18"></line>
                      <line x1="6" y1="6" x2="18" y2="18"></line>
                    </>
                  ) : (
                    <>
                      <line x1="4" y1="7" x2="20" y2="7"></line>
                      <line x1="4" y1="12" x2="20" y2="12"></line>
                      <line x1="4" y1="17" x2="20" y2="17"></line>
                    </>
                  )}
                </svg>
              </button>
            </div>
          </div>
        </div>

        {/* Mobile Navigation Dropdown */}
        {isMobileMenuOpen && (
          <div
            style={{
              padding: '1.25rem 2rem',
              backgroundColor: '#F7F4ED',
              borderTop: '1px solid var(--border-color)',
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem',
              animation: 'fadeIn 0.25s ease-out'
            }}
          >
            <Link
              to="/"
              onClick={() => setIsMobileMenuOpen(false)}
              style={{
                color: 'var(--text-main)',
                fontSize: '0.85rem',
                letterSpacing: '0.12em',
                textTransform: 'uppercase',
                fontWeight: 500,
                padding: '0.35rem 0'
              }}
            >
              The Sanctuary
            </Link>
            <Link
              to="/rooms"
              onClick={() => setIsMobileMenuOpen(false)}
              style={{
                color: 'var(--text-main)',
                fontSize: '0.85rem',
                letterSpacing: '0.12em',
                textTransform: 'uppercase',
                fontWeight: 500,
                padding: '0.35rem 0'
              }}
            >
              Accommodations
            </Link>
            <Link
              to="/#facilities"
              onClick={() => setIsMobileMenuOpen(false)}
              style={{
                color: 'var(--text-main)',
                fontSize: '0.85rem',
                letterSpacing: '0.12em',
                textTransform: 'uppercase',
                fontWeight: 500,
                padding: '0.35rem 0'
              }}
            >
              Pilgrim Comfort
            </Link>
            <Link
              to="/#location"
              onClick={() => setIsMobileMenuOpen(false)}
              style={{
                color: 'var(--text-main)',
                fontSize: '0.85rem',
                letterSpacing: '0.12em',
                textTransform: 'uppercase',
                fontWeight: 500,
                padding: '0.35rem 0'
              }}
            >
              Location
            </Link>
            <Link
              to="/contact"
              onClick={() => setIsMobileMenuOpen(false)}
              style={{
                color: 'var(--text-main)',
                fontSize: '0.85rem',
                letterSpacing: '0.12em',
                textTransform: 'uppercase',
                fontWeight: 500,
                padding: '0.35rem 0'
              }}
            >
              Contact & Directions
            </Link>
            <Link
              to="/status"
              onClick={() => setIsMobileMenuOpen(false)}
              style={{
                color: 'var(--text-main)',
                fontSize: '0.85rem',
                letterSpacing: '0.12em',
                textTransform: 'uppercase',
                fontWeight: 500,
                padding: '0.35rem 0'
              }}
            >
              Check Reservation Status
            </Link>

            <div style={{ paddingTop: '0.85rem', borderTop: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.45rem', fontSize: '0.82rem' }}>
              <span style={{ fontSize: '0.7rem', letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>
                Call for Directions &amp; WhatsApp
              </span>
              {PROPERTY_CONTACT_PHONES.map((ph) => (
                <a key={ph.e164} href={ph.telHref} style={{ color: 'var(--color-primary)', fontWeight: 600 }}>
                  📞 {ph.display}
                </a>
              ))}
              <a
                href={getWhatsappUrl('Namaste, I would like to inquire about Venkata Durga Rooms (VDR), Vadapalli.')}
                target="_blank"
                rel="noreferrer"
                style={{ color: 'var(--status-confirmed)', fontWeight: 600 }}
              >
                💬 WhatsApp ({PROPERTY_WHATSAPP_DISPLAY})
              </a>
            </div>
            
            <div style={{ paddingTop: '1rem', borderTop: '1px solid var(--border-color)' }}>
              {isAuthenticated ? (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <button
                    onClick={() => {
                      setIsDashboardActive(!isDashboardActive);
                      setIsMobileMenuOpen(false);
                    }}
                    className="btn btn-primary"
                    style={{ fontSize: '0.78rem', padding: '0.5rem 1rem' }}
                  >
                    {isDashboardActive ? 'Switch to Public Site' : 'Owner Dashboard'}
                  </button>
                  <button
                    onClick={logout}
                    style={{ color: 'var(--text-muted)', background: 'none', border: 'none', fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.06em' }}
                  >
                    Logout
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => {
                    setIsLoginModalOpen(true);
                    setIsMobileMenuOpen(false);
                  }}
                  style={{
                    background: 'none',
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '0.6rem',
                    width: '100%',
                    color: 'var(--text-muted)',
                    fontSize: '0.8rem',
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    cursor: 'pointer'
                  }}
                >
                  🔒 Management Login
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Owner Login Modal */}
      <OwnerLoginModal
        key={hasAuthRouteOrToken ? authUrlKey : 'owner-login-default'}
        isOpen={effectiveLoginModalOpen}
        onClose={() => {
          setIsLoginModalOpen(false);
          if (hasAuthRouteOrToken) {
            setDismissedAuthUrlKey(authUrlKey);
          }
        }}
      />
    </>
  );
};

export default Navbar;
