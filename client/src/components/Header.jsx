import React, { useState } from "react";
import { BookOpen, Bell, LogOut, CheckCircle2, Menu, X } from "lucide-react";
import { Badge, Button } from "./ui";

export default function Header({
  user,
  notifications = [],
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onNotificationAction,
  onLogout,
  sidebarOpen = false,
  onToggleSidebar = null,
}) {
  const [showNotifs, setShowNotifs] = useState(false);
  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <header className="topbar no-print">
      <div className="topbar-inner">
        <div className="row" style={{ gap: 10 }}>
          {onToggleSidebar && (
            <button
              type="button"
              className="btn btn-outline btn-sm mobile-menu-btn"
              onClick={onToggleSidebar}
              aria-label={sidebarOpen ? "Close navigation menu" : "Open navigation menu"}
            >
              {sidebarOpen ? <X size={16} /> : <Menu size={16} />}
            </button>
          )}
          <div className="brand">
            <span className="brand-mark">
              <BookOpen size={18} />
            </span>
            <div>
              <div style={{ lineHeight: 1.2 }}>AI-Assisted Personalized Learning</div>
              <div style={{ fontSize: "0.73rem", fontWeight: 500, color: "var(--text-secondary)" }}>
                Academic Portal
              </div>
            </div>
          </div>
        </div>

        <div className="row" style={{ gap: 10, position: "relative" }}>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setShowNotifs((v) => !v)}
            title="Notifications"
            aria-label={`Notifications (${unreadCount} unread)`}
          >
            <Bell size={15} />
            <span>{unreadCount}</span>
          </button>

          {showNotifs && (
            <div
              className="card"
              style={{
                position: "absolute",
                top: 44,
                right: 0,
                width: "min(350px, calc(100vw - 24px))",
                zIndex: 60,
                boxShadow: "var(--shadow-md)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 10,
                }}
              >
                <strong style={{ fontSize: "0.9rem" }}>Alerts & Reminders</strong>
                <div className="row" style={{ gap: 6 }}>
                  {unreadCount > 0 && onMarkAllNotificationsRead && (
                    <Button variant="outline" size="sm" onClick={onMarkAllNotificationsRead}>
                      Mark all read
                    </Button>
                  )}
                  <Button variant="outline" size="sm" onClick={() => setShowNotifs(false)}>
                    Close
                  </Button>
                </div>
              </div>

              {notifications.length === 0 ? (
                <p style={{ fontSize: "0.84rem", color: "var(--text-secondary)", margin: 0 }}>
                  You have no notifications right now.
                </p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 290, overflowY: "auto" }}>
                  {notifications.map((n) => (
                    <div
                      key={n.id}
                      className="card-subtle"
                      style={{ padding: 10, opacity: n.read ? 0.65 : 1 }}
                    >
                      <div style={{ fontWeight: 600, fontSize: "0.82rem" }}>{n.title}</div>
                      <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 2 }}>
                        {n.message}
                      </div>
                      <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
                        {n.actionTarget && onNotificationAction && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => {
                              setShowNotifs(false);
                              onNotificationAction(n);
                            }}
                          >
                            {n.actionTarget.tab === "materials"
                              ? "Open Material"
                              : n.actionTarget.tab === "assistant"
                              ? "Ask AI Tutor"
                              : "Practice Quiz"}
                          </Button>
                        )}
                        {!n.read && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onMarkNotificationRead(n.id)}
                          >
                            <CheckCircle2 size={13} /> Mark read
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div
            className="row"
            style={{
              gap: 8,
              padding: "4px 10px",
              borderRadius: "var(--radius-md)",
              background: "var(--surface-muted)",
              border: "1px solid var(--border)",
            }}
          >
            <span style={{ fontSize: "0.83rem", fontWeight: 600 }}>{user.name}</span>
            <Badge tone="burgundy">{user.role}</Badge>
          </div>

          <Button variant="outline" size="sm" onClick={onLogout}>
            <LogOut size={14} /> Sign out
          </Button>
        </div>
      </div>
    </header>
  );
}
