import React from "react";

export function Card({ subtle = false, className = "", children, ...props }) {
  return (
    <div className={`${subtle ? "card-subtle" : "card"} ${className}`.trim()} {...props}>
      {children}
    </div>
  );
}

export function PageHeader({ title, subtitle = "", actions = null, className = "" }) {
  return (
    <div className={`page-header ${className}`.trim()}>
      <div>
        <h2 className="page-header-title">{title}</h2>
        {subtitle && <p className="page-header-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="row wrap" style={{ gap: 8 }}>{actions}</div>}
    </div>
  );
}

const BADGE_MAP = {
  burgundy: "badge-burgundy",
  primary: "badge-burgundy",
  neutral: "badge-neutral",
  success: "badge-green",
  warning: "badge-amber",
  danger: "badge-red",
};

export function Badge({ tone = "neutral", className = "", children, ...props }) {
  return (
    <span className={`badge ${BADGE_MAP[tone] || "badge-neutral"} ${className}`.trim()} {...props}>
      {children}
    </span>
  );
}

export function ProgressBar({ value = 0, color = "var(--primary)", className = "" }) {
  const safeVal = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div className={`progress-track ${className}`.trim()} role="progressbar" aria-valuenow={safeVal} aria-valuemin={0} aria-valuemax={100}>
      <div className="progress-fill" style={{ width: `${safeVal}%`, background: color }} />
    </div>
  );
}
