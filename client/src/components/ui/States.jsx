import React from "react";
import { AlertCircle, Inbox, Loader2 } from "lucide-react";

export function LoadingState({ label = "Loading..." }) {
  return (
    <div
      className="card"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 10,
        padding: 28,
        color: "var(--text-secondary)",
        fontSize: "0.9rem",
      }}
    >
      <Loader2 size={18} />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({ title = "Nothing to display yet", description = "", action = null }) {
  return (
    <div className="empty-state">
      <Inbox size={24} style={{ color: "var(--text-secondary)", marginBottom: 6 }} />
      <div style={{ fontWeight: 600, fontSize: "0.92rem", color: "var(--text)" }}>{title}</div>
      {description && (
        <div style={{ fontSize: "0.84rem", color: "var(--text-secondary)", marginTop: 4 }}>
          {description}
        </div>
      )}
      {action && <div style={{ marginTop: 12 }}>{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onDismiss = null, onRetry = null }) {
  if (!message) return null;
  return (
    <div
      className="alert alert-error no-print"
      role="alert"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        flexWrap: "wrap",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <AlertCircle size={16} />
        <span>{message}</span>
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        {onRetry && (
          <button type="button" className="btn btn-outline btn-sm" onClick={onRetry}>
            Try again
          </button>
        )}
        {onDismiss && (
          <button type="button" className="btn btn-outline btn-sm" onClick={onDismiss}>
            Dismiss
          </button>
        )}
      </div>
    </div>
  );
}
