import React, { useState } from "react";
import { getFriendlyErrorMessage } from "../services/errorMessages";

function ChartState({ loading, error, isEmpty, emptyText, children }) {
  if (loading) {
    return (
      <div className="chart-empty text-muted">
        Loading visualization...
      </div>
    );
  }
  if (error) {
    return <div className="alert alert-error">{getFriendlyErrorMessage(error, "analytics")}</div>;
  }
  if (isEmpty) {
    return <div className="chart-empty text-muted">{emptyText}</div>;
  }
  return children;
}

export function LineTrendChart({
  data = [],
  valueKey = "scorePercent",
  labelKey = "label",
  detailKey = null,
  height = 210,
  maxY = 100,
  suffix = "%",
  strokeColor = "#2563eb",
  loading = false,
  error = "",
  emptyText = "No trend data available yet.",
  ariaLabel = "Score trend line chart",
}) {
  const [hoveredIdx, setHoveredIdx] = useState(null);
  const validData = Array.isArray(data) ? data : [];

  return (
    <ChartState
      loading={loading}
      error={error}
      isEmpty={validData.length === 0}
      emptyText={emptyText}
    >
      <div className="chart-wrap">
        {hoveredIdx !== null && validData[hoveredIdx] && (
          <div className="chart-tooltip">
            <strong>{validData[hoveredIdx][labelKey]}</strong>:{" "}
            {validData[hoveredIdx][valueKey]}
            {suffix}
            {detailKey && validData[hoveredIdx][detailKey]
              ? ` (${validData[hoveredIdx][detailKey]})`
              : ""}
          </div>
        )}
        <svg
          viewBox={`0 0 560 ${height}`}
          className="analytics-svg"
          role="img"
          aria-label={ariaLabel}
        >
          {(() => {
            const padL = 42;
            const padR = 20;
            const padT = 18;
            const padB = 34;
            const w = 560 - padL - padR;
            const h = height - padT - padB;
            const yTicks = [0, 25, 50, 75, 100].filter((t) => t <= maxY);

            const coords = validData.map((d, idx) => {
              const rawVal = Number(d[valueKey]) || 0;
              const ratioY = Math.max(0, Math.min(1, rawVal / (maxY || 100)));
              const x =
                validData.length === 1
                  ? padL + w / 2
                  : padL + (idx / (validData.length - 1)) * w;
              const y = padT + h - ratioY * h;
              return { x, y, item: d, idx };
            });

            const polyPoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
            const areaPoints =
              coords.length > 1
                ? `${coords[0].x.toFixed(1)},${(padT + h).toFixed(1)} ${polyPoints} ${coords[coords.length - 1].x.toFixed(1)},${(padT + h).toFixed(1)}`
                : null;

            return (
              <>
                {yTicks.map((tick) => {
                  const y = padT + h - (tick / (maxY || 100)) * h;
                  return (
                    <g key={tick}>
                      <line
                        x1={padL}
                        x2={padL + w}
                        y1={y}
                        y2={y}
                        stroke="#e2e8f0"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={padL - 8}
                        y={y + 4}
                        textAnchor="end"
                        fontSize="11"
                        fill="#64748b"
                      >
                        {tick}
                        {suffix}
                      </text>
                    </g>
                  );
                })}
                {areaPoints && (
                  <polygon points={areaPoints} fill={strokeColor} fillOpacity="0.1" />
                )}
                {coords.length > 1 && (
                  <polyline
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={polyPoints}
                  />
                )}
                {coords.map((c) => {
                  const showLabel =
                    coords.length <= 10 ||
                    c.idx === 0 ||
                    c.idx === coords.length - 1 ||
                    c.idx % Math.ceil(coords.length / 7) === 0;
                  return (
                    <g
                      key={c.idx}
                      onMouseEnter={() => setHoveredIdx(c.idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      style={{ cursor: "pointer" }}
                    >
                      <circle
                        cx={c.x}
                        cy={c.y}
                        r={hoveredIdx === c.idx ? 6 : 4}
                        fill="#ffffff"
                        stroke={strokeColor}
                        strokeWidth="2.5"
                      />
                      {showLabel && (
                        <text
                          x={c.x}
                          y={height - 10}
                          textAnchor="middle"
                          fontSize="10.5"
                          fill="#475569"
                        >
                          {String(c.item[labelKey] || "").slice(0, 12)}
                        </text>
                      )}
                    </g>
                  );
                })}
              </>
            );
          })()}
        </svg>
      </div>
    </ChartState>
  );
}

export function VerticalBarChart({
  items = [],
  height = 210,
  maxVal = null,
  suffix = "",
  loading = false,
  error = "",
  emptyText = "No distribution data yet.",
  ariaLabel = "Comparison bar chart",
}) {
  const [hoveredIdx, setHoveredIdx] = useState(null);
  const validItems = Array.isArray(items) ? items : [];

  return (
    <ChartState
      loading={loading}
      error={error}
      isEmpty={validItems.length === 0}
      emptyText={emptyText}
    >
      <div className="chart-wrap">
        {hoveredIdx !== null && validItems[hoveredIdx] && (
          <div className="chart-tooltip">
            <strong>{validItems[hoveredIdx].label}</strong>:{" "}
            {validItems[hoveredIdx].value}
            {suffix}
            {validItems[hoveredIdx].detail ? ` (${validItems[hoveredIdx].detail})` : ""}
          </div>
        )}
        <svg
          viewBox={`0 0 560 ${height}`}
          className="analytics-svg"
          role="img"
          aria-label={ariaLabel}
        >
          {(() => {
            const padL = 38;
            const padR = 16;
            const padT = 22;
            const padB = 42;
            const w = 560 - padL - padR;
            const h = height - padT - padB;
            const computedMax =
              maxVal ||
              Math.max(1, ...validItems.map((it) => Number(it.value) || 0));
            const step = w / validItems.length;
            const barW = Math.min(48, Math.max(14, step * 0.56));

            return (
              <>
                {[0, 0.5, 1].map((frac) => {
                  const y = padT + h - frac * h;
                  const labelVal = Math.round(computedMax * frac);
                  return (
                    <g key={frac}>
                      <line
                        x1={padL}
                        x2={padL + w}
                        y1={y}
                        y2={y}
                        stroke="#e2e8f0"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={padL - 8}
                        y={y + 4}
                        textAnchor="end"
                        fontSize="11"
                        fill="#64748b"
                      >
                        {labelVal}
                        {suffix}
                      </text>
                    </g>
                  );
                })}
                {validItems.map((it, idx) => {
                  const val = Math.max(0, Number(it.value) || 0);
                  const barH = Math.max(val > 0 ? 4 : 0, (val / computedMax) * h);
                  const x = padL + idx * step + (step - barW) / 2;
                  const y = padT + h - barH;
                  const color = it.color || "#2563eb";
                  return (
                    <g
                      key={it.key || idx}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      style={{ cursor: "pointer" }}
                    >
                      <rect
                        x={x}
                        y={y}
                        width={barW}
                        height={barH}
                        rx="5"
                        fill={color}
                        fillOpacity={hoveredIdx === idx ? 1 : 0.85}
                      />
                      <text
                        x={x + barW / 2}
                        y={Math.max(13, y - 5)}
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="600"
                        fill="#0f172a"
                      >
                        {val}
                        {suffix}
                      </text>
                      <text
                        x={x + barW / 2}
                        y={height - 12}
                        textAnchor="middle"
                        fontSize="10.5"
                        fill="#475569"
                      >
                        {String(it.shortLabel || it.label || "").slice(0, 14)}
                      </text>
                    </g>
                  );
                })}
              </>
            );
          })()}
        </svg>
      </div>
    </ChartState>
  );
}

export function DoughnutChart({
  segments = [],
  centerValue = "0",
  centerLabel = "Total",
  loading = false,
  error = "",
  emptyText = "No segments available.",
  ariaLabel = "Breakdown doughnut chart",
}) {
  const [hoveredIdx, setHoveredIdx] = useState(null);
  const valid = (Array.isArray(segments) ? segments : []).filter(
    (s) => Number(s.value) >= 0
  );
  const total = valid.reduce((sum, s) => sum + (Number(s.value) || 0), 0);

  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  let cumulative = 0;

  return (
    <ChartState
      loading={loading}
      error={error}
      isEmpty={valid.length === 0 || total === 0}
      emptyText={emptyText}
    >
      <div className="doughnut-layout">
        <svg
          width="148"
          height="148"
          viewBox="0 0 148 148"
          role="img"
          aria-label={ariaLabel}
        >
          <circle
            cx="74"
            cy="74"
            r={radius}
            fill="none"
            stroke="#eef2f6"
            strokeWidth="18"
          />
          {valid.map((seg, idx) => {
            const val = Number(seg.value) || 0;
            if (val <= 0) return null;
            const dash = (val / total) * circumference;
            const offset = -cumulative;
            cumulative += dash;
            return (
              <circle
                key={seg.label || idx}
                cx="74"
                cy="74"
                r={radius}
                fill="none"
                stroke={seg.color || "#2563eb"}
                strokeWidth={hoveredIdx === idx ? 21 : 18}
                strokeDasharray={`${dash} ${circumference}`}
                strokeDashoffset={offset}
                transform="rotate(-90 74 74)"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                style={{ cursor: "pointer", transition: "stroke-width 0.15s ease" }}
              />
            );
          })}
          <text
            x="74"
            y="71"
            textAnchor="middle"
            fontSize="20"
            fontWeight="700"
            fill="#0f172a"
          >
            {centerValue}
          </text>
          <text
            x="74"
            y="89"
            textAnchor="middle"
            fontSize="11"
            fill="#64748b"
          >
            {centerLabel}
          </text>
        </svg>

        <div className="doughnut-legend">
          {valid.map((seg, idx) => (
            <div
              key={seg.label || idx}
              className="doughnut-legend-row"
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
            >
              <span
                className="legend-dot"
                style={{ backgroundColor: seg.color || "#2563eb" }}
              />
              <span style={{ flex: 1, fontSize: "0.85rem" }}>{seg.label}</span>
              <strong>{seg.value}</strong>
            </div>
          ))}
        </div>
      </div>
    </ChartState>
  );
}

const ACTIVITY_SERIES_KEYS = [
  { key: "MATERIAL_READ", label: "Material Read", color: "#2563eb" },
  { key: "AI_DOUBT", label: "AI Doubt", color: "#b45309" },
  { key: "AI_FOLLOW_UP", label: "Follow-up", color: "#0ea5e9" },
  { key: "QUIZ_ATTEMPT", label: "Quiz Attempt", color: "#15803d" },
];

export function ActivitySeriesChart({
  series = [],
  height = 200,
  loading = false,
  error = "",
  emptyText = "No learning activities recorded in this window.",
}) {
  const [hoveredIdx, setHoveredIdx] = useState(null);
  const valid = Array.isArray(series) ? series : [];
  const hasAny = valid.some((d) => (Number(d.total) || 0) > 0);

  return (
    <ChartState
      loading={loading}
      error={error}
      isEmpty={valid.length === 0 || !hasAny}
      emptyText={emptyText}
    >
      <div className="chart-wrap">
        {hoveredIdx !== null && valid[hoveredIdx] && (
          <div className="chart-tooltip">
            <strong>{valid[hoveredIdx].date || valid[hoveredIdx].label}</strong>:{" "}
            {valid[hoveredIdx].total} events (Read {valid[hoveredIdx].MATERIAL_READ}, Doubt{" "}
            {valid[hoveredIdx].AI_DOUBT}, Follow-up {valid[hoveredIdx].AI_FOLLOW_UP}, Quiz{" "}
            {valid[hoveredIdx].QUIZ_ATTEMPT})
          </div>
        )}
        <svg
          viewBox={`0 0 560 ${height}`}
          className="analytics-svg"
          role="img"
          aria-label="Learning activity frequency chart"
        >
          {(() => {
            const padL = 34;
            const padR = 12;
            const padT = 16;
            const padB = 34;
            const w = 560 - padL - padR;
            const h = height - padT - padB;
            const maxTotal = Math.max(1, ...valid.map((d) => Number(d.total) || 0));
            const step = w / valid.length;
            const barW = Math.min(34, Math.max(10, step * 0.62));

            return (
              <>
                {[0, 0.5, 1].map((frac) => {
                  const y = padT + h - frac * h;
                  return (
                    <g key={frac}>
                      <line
                        x1={padL}
                        x2={padL + w}
                        y1={y}
                        y2={y}
                        stroke="#e2e8f0"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={padL - 6}
                        y={y + 4}
                        textAnchor="end"
                        fontSize="10.5"
                        fill="#64748b"
                      >
                        {Math.round(maxTotal * frac)}
                      </text>
                    </g>
                  );
                })}
                {valid.map((bucket, idx) => {
                  const x = padL + idx * step + (step - barW) / 2;
                  let cursorY = padT + h;
                  const showLabel =
                    valid.length <= 7 || idx % 2 === 0 || idx === valid.length - 1;
                  return (
                    <g
                      key={bucket.date || bucket.label || idx}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      style={{ cursor: "pointer" }}
                    >
                      {ACTIVITY_SERIES_KEYS.map((meta) => {
                        const count = Number(bucket[meta.key]) || 0;
                        if (count <= 0) return null;
                        const segH = (count / maxTotal) * h;
                        cursorY -= segH;
                        return (
                          <rect
                            key={meta.key}
                            x={x}
                            y={cursorY}
                            width={barW}
                            height={segH}
                            fill={meta.color}
                            fillOpacity={hoveredIdx === idx ? 1 : 0.86}
                          />
                        );
                      })}
                      {showLabel && (
                        <text
                          x={x + barW / 2}
                          y={height - 10}
                          textAnchor="middle"
                          fontSize="10"
                          fill="#475569"
                        >
                          {String(bucket.label || bucket.date || "").slice(0, 8)}
                        </text>
                      )}
                    </g>
                  );
                })}
              </>
            );
          })()}
        </svg>
        <div className="row wrap mt-2" style={{ gap: 14 }}>
          {ACTIVITY_SERIES_KEYS.map((meta) => (
            <span key={meta.key} className="row text-muted" style={{ fontSize: "0.78rem", gap: 6 }}>
              <span className="legend-dot" style={{ backgroundColor: meta.color }} />
              {meta.label}
            </span>
          ))}
        </div>
      </div>
    </ChartState>
  );
}
