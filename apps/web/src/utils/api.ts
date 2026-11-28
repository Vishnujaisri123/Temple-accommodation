/**
 * Centralized API base URL resolver.
 * - In local development: defaults to 'http://localhost:5000/api'
 * - In production deployment (e.g. Vercel): uses VITE_API_URL if configured,
 *   or defaults to relative '/api' to prevent mixed-content blocks and 30-second
 *   TCP connection hangs against non-existent client localhost ports.
 */
export const getApiBase = (): string => {
  if (import.meta.env.VITE_API_URL) {
    return import.meta.env.VITE_API_URL;
  }
  if (
    typeof window !== 'undefined' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1'
  ) {
    return '/api';
  }
  return 'http://localhost:5000/api';
};

export const API_BASE = getApiBase();
