import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Toaster } from "sonner";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import Landing from "@/pages/Landing";
import Dashboard from "@/pages/Dashboard";

function LoadingScreen({ label = "LOADING…" }) {
  return (
    <div className="min-h-screen bg-[#08090a] text-zinc-500 flex items-center justify-center mono">
      <span className="ticker">{label}</span>
    </div>
  );
}

// Login page — if already signed in, bounce back into the app.
function LoginGate({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (user) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  return (
    <div className="App">
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            {/* The app is fully browsable without an account. */}
            <Route path="/" element={<Dashboard />} />
            <Route path="/dashboard" element={<Navigate to="/" replace />} />
            <Route path="/login" element={<LoginGate><Landing /></LoginGate>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
        <Toaster theme="dark" position="bottom-right" mobileOffset={{ bottom: 84 }} richColors closeButton />
      </AuthProvider>
    </div>
  );
}
