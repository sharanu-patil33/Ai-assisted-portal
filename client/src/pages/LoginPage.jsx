// client/src/pages/LoginPage.jsx
// FR-01, SEC-01, SEC-07, SEC-08: Split-Screen Sign In with explicit labels, placeholders & Dev quick-fill
import React, { useState } from "react";
import { GraduationCap } from "lucide-react";
import { authApi } from "../services/platformService";
import { getFriendlyErrorMessage } from "../services/errorMessages";
import { Button, Card, ErrorState, FormField, Input, PasswordInput } from "../components/ui";
import PublicHeader from "../components/PublicHeader";

const IS_DEV = import.meta.env.DEV;

export default function LoginPage({ onAuthenticated, onNavigateView }) {
  const [email, setEmail] = useState(IS_DEV ? "student@edu.local" : "");
  const [password, setPassword] = useState(IS_DEV ? "Student@123" : "");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    if (!email.trim()) {
      setError("Please enter your email address.");
      return;
    }
    if (!password) {
      setError("Please enter your password.");
      return;
    }
    setLoading(true);
    try {
      const res = await authApi.login({ email: email.trim(), password });
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "auth"));
    } finally {
      setLoading(false);
    }
  }

  function fillDemo(demoEmail, demoPassword) {
    setEmail(demoEmail);
    setPassword(demoPassword);
    setError("");
  }

  return (
    <div className="auth-split">
      <PublicHeader activeView="login" onNavigate={onNavigateView} />

      <div className="auth-split-grid">
        <Card style={{ padding: 28 }}>
          <div className="row" style={{ gap: 10, marginBottom: 14 }}>
            <span className="brand-mark">
              <GraduationCap size={19} />
            </span>
            <div>
              <h1 style={{ margin: 0, fontSize: "1.25rem", color: "var(--text)" }}>
                Sign in to your account
              </h1>
              <p style={{ margin: "2px 0 0", fontSize: "0.85rem", color: "var(--text-secondary)" }}>
                Access your courses, AI course assistant, and adaptive practice quizzes.
              </p>
            </div>
          </div>

          {error && (
            <div style={{ marginBottom: 14 }}>
              <ErrorState message={error} onDismiss={() => setError("")} />
            </div>
          )}

          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <FormField label="Email address" htmlFor="login-email" required>
              <Input
                id="login-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your email address"
                autoComplete="email"
                required
              />
            </FormField>

            <FormField label="Password" htmlFor="login-password" required>
              <PasswordInput
                id="login-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                autoComplete="current-password"
                required
              />
            </FormField>

            <Button type="submit" disabled={loading} style={{ width: "100%", marginTop: 4 }}>
              {loading ? "Signing in..." : "Sign In"}
            </Button>
          </form>

          <div
            style={{
              marginTop: 18,
              paddingTop: 14,
              borderTop: "1px solid var(--border)",
              fontSize: "0.86rem",
              color: "var(--text-secondary)",
              textAlign: "center",
            }}
          >
            New student?{" "}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ color: "var(--primary)", padding: "2px 6px" }}
              onClick={() => onNavigateView && onNavigateView("register")}
            >
              Create a student account
            </button>
          </div>

          {IS_DEV && (
            <div
              style={{
                marginTop: 16,
                paddingTop: 12,
                borderTop: "1px solid var(--border)",
              }}
            >
              <div
                style={{
                  fontSize: "0.75rem",
                  fontWeight: 600,
                  color: "var(--text-secondary)",
                  marginBottom: 8,
                }}
              >
                Development Demo Accounts
              </div>
              <div className="row wrap" style={{ gap: 8 }}>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => fillDemo("student@edu.local", "Student@123")}
                >
                  Student Demo
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => fillDemo("teacher@edu.local", "Teacher@123")}
                >
                  Teacher Demo
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => fillDemo("admin@edu.local", "Admin@123")}
                >
                  Admin Demo
                </Button>
              </div>
            </div>
          )}
        </Card>

        <div className="auth-visual-panel">
          <svg
            viewBox="0 0 440 280"
            style={{ width: "100%", height: "auto", display: "block", marginBottom: 18 }}
            role="img"
            aria-label="Illustration of structured course materials, adaptive quizzes, and mastery tracking"
          >
            <rect x="0" y="0" width="440" height="280" rx="10" fill="#FAF9F7" />
            <rect x="28" y="28" width="384" height="224" rx="8" fill="#FFFFFF" stroke="#E8E5E2" />
            <rect x="48" y="48" width="140" height="10" rx="4" fill="#762F3D" />
            <rect x="48" y="68" width="220" height="8" rx="4" fill="#E8E5E2" />
            <rect x="48" y="96" width="164" height="72" rx="6" fill="#F5EAEC" stroke="#DFC3C9" />
            <rect x="62" y="112" width="90" height="8" rx="3" fill="#762F3D" />
            <rect x="62" y="130" width="128" height="7" rx="3" fill="#D4CFC9" />
            <rect x="62" y="146" width="106" height="7" rx="3" fill="#D4CFC9" />
            <rect x="228" y="96" width="164" height="72" rx="6" fill="#F3F1EE" stroke="#E8E5E2" />
            <rect x="242" y="112" width="100" height="8" rx="3" fill="#292929" />
            <rect x="242" y="132" width="132" height="10" rx="5" fill="#E8E5E2" />
            <rect x="242" y="132" width="96" height="10" rx="5" fill="#762F3D" />
            <rect x="48" y="184" width="344" height="46" rx="6" fill="#FFFFFF" stroke="#E8E5E2" />
            <circle cx="72" cy="207" r="10" fill="#F5EAEC" stroke="#762F3D" strokeWidth="1.5" />
            <path d="M68 207 l3 3 l5 -6" fill="none" stroke="#762F3D" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            <rect x="94" y="198" width="180" height="8" rx="3" fill="#292929" />
            <rect x="94" y="212" width="120" height="6" rx="3" fill="#737373" />
          </svg>
          <h2 style={{ margin: "0 0 8px", fontSize: "1.12rem", color: "var(--text)" }}>
            Learning grounded in your actual syllabus
          </h2>
          <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--text-secondary)" }}>
            Ask verified questions from approved course materials, practice with adaptive quizzes,
            and focus study time where topic mastery needs reinforcement.
          </p>
        </div>
      </div>
    </div>
  );
}
