import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Lock, Moon, Sun } from 'lucide-react';
import { useAuth } from '../context/authContextStore';
import { useTheme } from '../context/themeContextStore';
import { usePageTransition } from '../context/pageTransitionStore';
import OwnerLoginModal from './OwnerLoginModal';
import {
  getWhatsappUrl,
  PROPERTY_CONTACT_PHONES,
  PROPERTY_WHATSAPP_DISPLAY
} from '../config/siteConfig';

interface NavbarProps {
  onOpenOwnerLogin?: () => void;
}

const DESKTOP_LINKS = [
  { label: 'The Sanctuary', to: '/' },
  { label: 'Accommodations', to: '/rooms' },
  { label: 'Pilgrim Comfort', to: '/#facilities' },
  { label: 'Location', to: '/#location' },
  { label: 'Contact', to: '/contact' },
  { label: 'Status', to: '/status' }
];

const Navbar: React.FC<NavbarProps> = () => {
  const location = useLocation();
  const { theme, toggleTheme } = useTheme();
  const { navigateWithTransition } = usePageTransition();
  const { isAuthenticated, isDashboardActive, setIsDashboardActive, logout } = useAuth();

  const handleHeaderNavClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    to: string,
    closeMobile?: boolean
  ) => {
    if (closeMobile) setIsMobileMenuOpen(false);
    // Only intercept clean left clicks on / and /rooms transitions (leave new-tab/modifiers native)
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
      return;
    }
    if (to === '/' || to === '/rooms') {
      e.preventDefault();
      navigateWithTransition(to);
    }
  };

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [dismissedAuthUrlKey, setDismissedAuthUrlKey] = useState<string | null>(null);
  const menuToggleRef = useRef<HTMLButtonElement | null>(null);

  const authUrlKey = `${location.pathname.toLowerCase()}${location.search}`;
  const searchParams = new URLSearchParams(location.search);
  const hasAuthRouteOrToken =
    location.pathname.toLowerCase().startsWith('/reset-password') ||
    location.pathname.toLowerCase().startsWith('/verify-email') ||
    Boolean(searchParams.get('resetToken') || searchParams.get('verifyToken'));
  const effectiveLoginModalOpen =
    isLoginModalOpen || (hasAuthRouteOrToken && dismissedAuthUrlKey !== authUrlKey);

  const closeMenuAndReturnFocus = () => {
    setIsMobileMenuOpen(false);
    window.requestAnimationFrame(() => {
      menuToggleRef.current?.focus();
    });
  };

  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsMobileMenuOpen(false);
        window.requestAnimationFrame(() => {
          menuToggleRef.current?.focus();
        });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMobileMenuOpen]);

  const isRouteActive = (to: string): boolean => {
    if (to === '/') return location.pathname === '/' && !location.hash;
    if (to.startsWith('/#')) return location.pathname === '/' && location.hash === to.slice(1);
    return location.pathname === to || (to !== '/' && location.pathname.startsWith(`${to}/`));
  };

  const nextThemeLabel = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <>
      <header className="vdr-hdr">
        <div className="vdr-hdr__inner">
          {/* Left: VDR Medallion + Venkata Durga Rooms (single accessible name) */}
          <Link
            to="/"
            className="vdr-hdr__brand"
            aria-label="Venkata Durga Rooms — Home"
            onClick={(e) => handleHeaderNavClick(e, '/', true)}
          >
            <img
              src="/favicon-192x192.png"
              alt=""
              aria-hidden="true"
              width={44}
              height={44}
              className="vdr-hdr__logo"
            />
            <span className="vdr-hdr__brand-text" aria-hidden="true">
              <span className="vdr-hdr__name">Venkata Durga Rooms</span>
              <span className="vdr-hdr__sub">శ్రీ వేంకటేశ్వర స్వామి సన్నిధి • వాడపల్లి</span>
            </span>
          </Link>

          {/* Center (Desktop): Compact Pill Navigation with vertical label roll */}
          <nav className="vdr-hdr__nav" aria-label="Main navigation">
            {DESKTOP_LINKS.map((item) => {
              const active = isRouteActive(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  className="vdr-hdr__link"
                  onClick={(e) => handleHeaderNavClick(e, item.to)}
                >
                  <span className="vdr-hdr__fill" aria-hidden="true" />
                  <span className="vdr-hdr__face">{item.label}</span>
                  <span className="vdr-hdr__face-alt" aria-hidden="true">
                    {item.label}
                  </span>
                  {active && <span className="vdr-hdr__dot" aria-hidden="true" />}
                </Link>
              );
            })}
          </nav>

          {/* Right (Desktop): Theme Toggle + Reserve Stay + Owner */}
          <div className="vdr-hdr__actions">
            <button
              type="button"
              onClick={toggleTheme}
              className="vdr-hdr__theme-btn"
              aria-label={nextThemeLabel}
              title={nextThemeLabel}
            >
              {theme === 'dark' ? (
                <Sun size={18} aria-hidden="true" focusable="false" />
              ) : (
                <Moon size={18} aria-hidden="true" focusable="false" />
              )}
            </button>

            <Link to="/book" className="vdr-btn vdr-hdr__reserve">
              Reserve Stay
            </Link>

            {isAuthenticated ? (
              <>
                <button
                  type="button"
                  onClick={() => setIsDashboardActive(!isDashboardActive)}
                  className={`vdr-hdr__owner-btn ${
                    isDashboardActive ? 'vdr-hdr__owner-btn--active' : ''
                  }`}
                >
                  <span>{isDashboardActive ? 'Public Site' : 'Dashboard'}</span>
                </button>
                <button
                  type="button"
                  onClick={logout}
                  className="vdr-hdr__owner-btn"
                  title="Logout"
                >
                  <span>Exit</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setIsLoginModalOpen(true)}
                className="vdr-hdr__owner-btn"
                title="Management login"
              >
                <Lock size={13} aria-hidden="true" focusable="false" />
                <span>Owner</span>
              </button>
            )}
          </div>

          {/* Mobile Controls: Always-reachable Theme Toggle + Menu Trigger */}
          <div className="vdr-hdr__mobile-controls">
            <button
              type="button"
              onClick={toggleTheme}
              className="vdr-hdr__theme-btn"
              aria-label={nextThemeLabel}
              title={nextThemeLabel}
            >
              {theme === 'dark' ? (
                <Sun size={18} aria-hidden="true" focusable="false" />
              ) : (
                <Moon size={18} aria-hidden="true" focusable="false" />
              )}
            </button>

            <button
              ref={menuToggleRef}
              type="button"
              onClick={() => {
                if (isMobileMenuOpen) {
                  closeMenuAndReturnFocus();
                } else {
                  setIsMobileMenuOpen(true);
                }
              }}
              aria-expanded={isMobileMenuOpen}
              aria-controls="vdr-mobile-drawer"
              aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="vdr-hdr__burger"
            >
              <span className="vdr-hdr__burger-lines" aria-hidden="true">
                <span className="vdr-hdr__burger-line vdr-hdr__burger-line--top" />
                <span className="vdr-hdr__burger-line vdr-hdr__burger-line--bottom" />
              </span>
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {isMobileMenuOpen && (
          <div id="vdr-mobile-drawer" className="vdr-hdr__drawer">
            <Link
              to="/book"
              className="vdr-btn"
              style={{ width: '100%', marginBottom: '0.35rem' }}
              onClick={() => setIsMobileMenuOpen(false)}
            >
              Reserve Stay
            </Link>

            {DESKTOP_LINKS.map((item) => {
              const active = isRouteActive(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  onClick={(e) => handleHeaderNavClick(e, item.to, true)}
                  className="vdr-hdr__drawer-link"
                >
                  <span>{item.label}</span>
                </Link>
              );
            })}

            <div
              style={{
                borderTop: '1px solid var(--vdr-nav-border)',
                marginTop: '0.45rem',
                paddingTop: '0.75rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.45rem'
              }}
            >
              {isAuthenticated ? (
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setIsDashboardActive(!isDashboardActive);
                      setIsMobileMenuOpen(false);
                    }}
                    className="vdr-hdr__drawer-link"
                    style={{ flex: 1 }}
                  >
                    <span>{isDashboardActive ? 'Public Site' : 'Owner Dashboard'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      logout();
                      setIsMobileMenuOpen(false);
                    }}
                    className="vdr-hdr__drawer-link"
                    style={{ flex: '0 0 auto', width: 'auto' }}
                  >
                    <span>Logout</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setIsLoginModalOpen(true);
                    setIsMobileMenuOpen(false);
                  }}
                  className="vdr-hdr__drawer-link"
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
                    <Lock size={15} aria-hidden="true" focusable="false" />
                    <span>Owner</span>
                  </span>
                </button>
              )}

              <div
                style={{
                  padding: '0.5rem 0.25rem 0',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.35rem',
                  fontSize: '0.84rem'
                }}
              >
                <span
                  style={{
                    fontSize: '0.68rem',
                    letterSpacing: '0.12em',
                    textTransform: 'uppercase',
                    color: 'var(--text-muted)',
                    fontWeight: 600
                  }}
                >
                  Call for Directions &amp; WhatsApp
                </span>
                {PROPERTY_CONTACT_PHONES.map((ph) => (
                  <a
                    key={ph.e164}
                    href={ph.telHref}
                    style={{ color: 'var(--color-primary)', fontWeight: 600 }}
                  >
                    {ph.display}
                  </a>
                ))}
                <a
                  href={getWhatsappUrl(
                    'Namaste, I would like to inquire about Venkata Durga Rooms (VDR), Vadapalli.'
                  )}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: 'var(--status-confirmed)', fontWeight: 600 }}
                >
                  WhatsApp ({PROPERTY_WHATSAPP_DISPLAY})
                </a>
              </div>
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
