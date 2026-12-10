import { useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { FloatingScene } from './components/FloatingScene';
import { Footer } from './components/Footer';
import { Navbar } from './components/Navbar';
import { SceneProvider } from './context/SceneContext';
import { ThemeProvider } from './hooks/useTheme';
import { Admin } from './pages/Admin';
import { Browse } from './pages/Browse';
import { ClaimVerify } from './pages/ClaimVerify';
import { FinderDashboard } from './pages/FinderDashboard';
import { Home } from './pages/Home';
import { ItemDetails } from './pages/ItemDetails';
import { Login } from './pages/Login';
import { NotFound } from './pages/NotFound';
import { ReportFound } from './pages/ReportFound';
import { initializeSession } from './services/api';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname]);
  return null;
}

function AppShell() {
  useEffect(() => {
    void initializeSession().catch((error: unknown) => {
      console.error('Unable to restore the VeriQuest session.', error);
    });
  }, []);

  return (
    <SceneProvider>
      <ScrollToTop />
      {/* Persistent full-screen 3D scene mounted at root outside router page content */}
      <FloatingScene />

      <div className="relative z-10 flex min-h-screen flex-col">
        <Navbar />
        <main className="flex-1">
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/browse" element={<Browse />} />
            <Route path="/report-found" element={<ReportFound />} />
            <Route path="/item/:id" element={<ItemDetails />} />
            <Route path="/claim" element={<ClaimVerify />} />
            <Route path="/claim/:id" element={<ClaimVerify />} />
            <Route path="/finder-dashboard" element={<FinderDashboard />} />
            <Route path="/login" element={<Login />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </main>
        <Footer />
      </div>
    </SceneProvider>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <AppShell />
      </BrowserRouter>
    </ThemeProvider>
  );
}
