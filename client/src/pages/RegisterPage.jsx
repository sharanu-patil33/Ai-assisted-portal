// client/src/pages/RegisterPage.jsx
// FR-01, SEC-01: Clean Student-Only Self-Registration with Password Confirmation
import React, { useState } from "react";
import { UserPlus } from "lucide-react";
import { authApi } from "../services/platformService";
import { getFriendlyErrorMessage } from "../services/errorMessages";
import { Button, Card, ErrorState, FormField, Input, PasswordInput } from "../components/ui";
import PublicHeader from "../components/PublicHeader";

export default function RegisterPage({ onAuthenticated, onNavigateView }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    if (trimmedName.length < 2) {
      setError("Please enter your full name (at least 2 characters).");
      return;
    }
    if (!trimmedEmail) {
      setError("Please enter a valid email address.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match. Re-enter the same password in both fields.");
      return;
    }

    setLoading(true);
    try {
      const res = await authApi.register({
        name: trimmedName,
        email: trimmedEmail,
        password,
        role: "Student",
      });
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "auth"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-split">
      <PublicHeader activeView="register" onNavigate={onNavigateView} />

      <div
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "28px 16px",
        }}
      >
        <Card style={{ width: "100%", maxWidth: 460, padding: 28 }}>
          <div className="row" style={{ gap: 10, marginBottom: 14 }}>
            <span className="brand-mark">
              <UserPlus size={18} />
            </span>
            <div>
              <h1 style={{ margin: 0, fontSize: "1.25rem", color: "var(--text)" }}>
                Create your student account
              </h1>
              <p style={{ margin: "2px 0 0", fontSize: "0.84rem", color: "var(--text-secondary)" }}>
                Public sign-up creates Student accounts. Faculty and Admin accounts are created by administrators.
              </p>
            </div>
          </div>

          {error && (
            <div style={{ marginBottom: 14 }}>
              <ErrorState message={error} onDismiss={() => setError("")} />
            </div>
          )}

          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <FormField label="Full name" htmlFor="reg-name" required>
              <Input
                id="reg-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter your full name"
                minLength={2}
                autoComplete="name"
                required
              />
            </FormField>

            <FormField label="Email address" htmlFor="reg-email" required>
              <Input
                id="reg-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your email address"
                autoComplete="email"
                required
              />
            </FormField>

            <FormField
              label="Password"
              htmlFor="reg-password"
              required
              hint="Minimum 8 characters with at least one letter and one number."
            >
              <PasswordInput
                id="reg-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Create a password"
                minLength={8}
                autoComplete="new-password"
                required
              />
            </FormField>

            <FormField label="Confirm password" htmlFor="reg-confirm-password" required>
              <PasswordInput
                id="reg-confirm-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your password"
                minLength={8}
                autoComplete="new-password"
                required
              />
            </FormField>

            <Button type="submit" disabled={loading} style={{ width: "100%", marginTop: 4 }}>
              {loading ? "Creating account..." : "Create Account"}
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
            Already have an account?{" "}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ color: "var(--primary)", padding: "2px 6px" }}
              onClick={() => onNavigateView && onNavigateView("login")}
            >
              Sign in
            </button>
          </div>
        </Card>
      </div>
    </div>
  );
}
