import React, { useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { useAuth } from './context/authContextStore';
import { SmoothScrollProvider } from './components/common/SmoothScrollProvider';
import { PageTransitionProvider } from './context/PageTransitionContext';
import ErrorBoundary from './components/common/ErrorBoundary';
import { SeoManager } from './components/seo/SeoManager';
import Navbar from './components/Navbar';
import AudioPlayer from './components/AudioPlayer';
import Home from './pages/Home';
import Rooms from './pages/Rooms';
import RoomDetails from './pages/RoomDetails';
import Booking from './pages/Booking';
import BookingStatus from './pages/BookingStatus';
import PaymentStatus from './pages/PaymentStatus';
import VerifyReservation from './pages/VerifyReservation';
import Contact from './pages/Contact';
import OwnerDashboard from './components/dashboard/OwnerDashboard';

const AdminRedirectHandler: React.FC<{
  isAuthenticated: boolean;
  setIsDashboardActive: (active: boolean) => void;
}> = ({ isAuthenticated, setIsDashboardActive }) => {
  useEffect(() => {
    if (!isAuthenticated) return;
    const timer = window.setTimeout(() => {
      setIsDashboardActive(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [isAuthenticated, setIsDashboardActive]);

  return <Navigate to="/" replace />;
};

const AppContent = () => {
  const { isAuthenticated, isDashboardActive, setIsDashboardActive } = useAuth();

  // Integrated Application State:
  // If authenticated owner has dashboard view active, render the Owner Dashboard within the same app
  if (isAuthenticated && isDashboardActive) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
        <Navbar />
        <main style={{ flex: 1 }}>
          <ErrorBoundary>
            <OwnerDashboard />
          </ErrorBoundary>
        </main>
      </div>
    );
  }

  // State 1: Public Customer-Facing Application
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <AudioPlayer />
      <Navbar />
      <main style={{ flex: 1 }}>
        <ErrorBoundary>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/rooms" element={<Rooms />} />
            <Route path="/rooms/:id" element={<RoomDetails />} />
            <Route path="/book" element={<Booking />} />
            <Route path="/book/:id" element={<Booking />} />
            <Route path="/payment/status" element={<PaymentStatus />} />
            <Route path="/status" element={<BookingStatus />} />
            <Route path="/verify/:token" element={<VerifyReservation />} />
            <Route path="/verify" element={<VerifyReservation />} />
            <Route path="/reset-password" element={<Home />} />
            <Route path="/verify-email" element={<Home />} />
            <Route path="/contact" element={<Contact />} />
            
            {/* Quick route to toggle owner dashboard if logged in */}
            <Route
              path="/admin"
              element={
                <AdminRedirectHandler
                  isAuthenticated={isAuthenticated}
                  setIsDashboardActive={setIsDashboardActive}
                />
              }
            />
          </Routes>
        </ErrorBoundary>
      </main>
    </div>
  );
};

export function AppShell() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <SmoothScrollProvider>
          <PageTransitionProvider>
            <SeoManager />
            <AppContent />
          </PageTransitionProvider>
        </SmoothScrollProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <Router>
        <AppShell />
      </Router>
    </ErrorBoundary>
  );
}

export default App;
