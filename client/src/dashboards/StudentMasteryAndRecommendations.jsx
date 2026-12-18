// client/src/dashboards/StudentMasteryAndRecommendations.jsx
import React, { useState } from "react";
import {
  TrendingUp,
  BookOpen,
  PlayCircle,
  AlertCircle,
  Info,
  Activity,
  MessageSquare,
  ChevronDown,
  ChevronUp,
} from "lucide-react";

function getClassificationBadge(cls) {
  if (cls === "strong") return "badge badge-green";
  if (cls === "moderate") return "badge badge-amber";
  if (cls === "weak") return "badge badge-red";
  return "badge badge-navy";
}

function getBarColor(cls) {
  if (cls === "strong") return "var(--green)";
  if (cls === "moderate") return "#d97706";
  if (cls === "weak") return "var(--red)";
  return "#94a3b8";
}

function formatActivityLabel(act) {
  if (act.type === "MATERIAL_READ") return "Material Studied";
  if (act.type === "AI_DOUBT") return "AI Doubt Asked";
  if (act.type === "AI_FOLLOW_UP") return `AI Follow-up (${act.mode || "follow_up"})`;
  if (act.type === "QUIZ_ATTEMPT") return `Quiz Submitted (${act.scorePercent ?? 0}%)`;
  return act.type;
}

export default function StudentMasteryAndRecommendations({
  courseId,
  dashboard,
  recommendations,
  activities,
  onNavigateTab,
  onNavigateTarget,
  onStartRecommendedQuiz,
}) {
  const [activityFilter, setActivityFilter] = useState("ALL");
  const [expandedTopicIds, setExpandedTopicIds] = useState({});

  const topicNameById = new Map(
    (dashboard.topicMastery || []).map((t) => [t.topicId, t.topicTitle])
  );
  const visibleActivities =
    activityFilter === "ALL"
      ? activities
      : activities.filter((a) => a.type === activityFilter);

  function toggleBreakdown(topicId) {
    setExpandedTopicIds((prev) => ({ ...prev, [topicId]: !prev[topicId] }));
  }

  return (
    <>
      <div className="grid-2">
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, gap: 8, flexWrap: "wrap" }}>
            <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--navy)" }}>
              Topic Mastery Breakdown
            </h3>
            <span
              title="Mastery = clamp(0, 100, round(0.90 × 14-day Quiz Accuracy + 0.10 × Material Engagement × 10 + Learning Trend [-8..+8] − AI Doubt Penalty [0..15])). AI follow-ups do not add doubt penalty."
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                fontSize: "0.74rem",
                color: "var(--text-subtle)",
                cursor: "help",
              }}
            >
              <Info size={13} /> Formula v2.0
            </span>
          </div>
          {dashboard.topicMastery.length === 0 ? (
            <p style={{ color: "var(--text-subtle)", fontSize: "0.88rem", margin: 0 }}>
              No topics defined for this course yet.
            </p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {dashboard.topicMastery.map((t) => {
                const isOpen = Boolean(expandedTopicIds[t.topicId]);
                const fb = t.factorBreakdown;
                return (
                  <div key={t.topicId} className="card-subtle" style={{ padding: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>{t.topicTitle}</div>
                        <div style={{ fontSize: "0.76rem", color: "var(--text-subtle)" }}>
                          {t.unitTitle} • Attempts: {t.attemptsCount}
                          {t.averageAccuracy !== null && t.averageAccuracy !== undefined
                            ? ` (Avg ${t.averageAccuracy}%, Best ${t.bestScore}%)`
                            : ""}{" "}
                          • Doubts: {t.doubtCount} • Reads: {t.materialReads || 0}
                          {t.performanceTrendDirection && t.performanceTrendDirection !== "no_data"
                            ? ` • Trend: ${t.performanceTrendDirection}`
                            : ""}
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ fontWeight: 700, fontSize: "0.9rem" }}>{t.masteryScore}%</span>
                        <span className={getClassificationBadge(t.classification)}>
                          {t.classification.replace("_", " ")}
                        </span>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          style={{ padding: "2px 6px" }}
                          onClick={() => toggleBreakdown(t.topicId)}
                          title="Inspect mastery factors"
                        >
                          {isOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        </button>
                      </div>
                    </div>
                    <div className="progress-track" style={{ marginTop: 8 }}>
                      <div
                        className="progress-fill"
                        style={{
                          width: `${t.masteryScore}%`,
                          background: getBarColor(t.classification),
                        }}
                      />
                    </div>
                    {isOpen && fb && (
                      <div
                        style={{
                          marginTop: 10,
                          paddingTop: 8,
                          borderTop: "1px solid var(--border)",
                          fontSize: "0.76rem",
                          color: "var(--text-muted)",
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))",
                          gap: 6,
                        }}
                      >
                        <div>Quiz Accuracy (14d): <strong>{fb.quizAccuracy}%</strong></div>
                        <div>Learning Trend: <strong>{fb.learningTrend >= 0 ? `+${fb.learningTrend}` : fb.learningTrend}</strong></div>
                        <div>Engagement (0-10): <strong>{fb.materialEngagement}</strong></div>
                        <div>Doubt Penalty: <strong>-{fb.aiDoubtPenalty}</strong></div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="card">
          <h3 style={{ margin: "0 0 12px", fontSize: "1rem", color: "var(--navy)", display: "flex", alignItems: "center", gap: 7 }}>
            <TrendingUp size={17} color="var(--blue)" /> Score Trend & Recommendations
          </h3>

          {dashboard.scoreTrend.length > 0 && (
            <div className="card-subtle" style={{ marginBottom: 14 }}>
              <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--text-subtle)", marginBottom: 8 }}>
                Recent Attempt Scores
              </div>
              <div style={{ display: "flex", alignItems: "flex-end", gap: 10, height: 84 }}>
                {dashboard.scoreTrend.map((pt) => (
                  <div
                    key={pt.attemptId}
                    style={{
                      flex: 1,
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    <span style={{ fontSize: "0.72rem", fontWeight: 600 }}>{pt.scorePercent}%</span>
                    <div
                      style={{
                        width: "100%",
                        maxWidth: 36,
                        height: `${Math.max(10, Math.round((pt.scorePercent / 100) * 52))}px`,
                        background:
                          pt.scorePercent >= 75
                            ? "var(--green)"
                            : pt.scorePercent >= 50
                            ? "#d97706"
                            : "var(--red)",
                        borderRadius: "4px 4px 0 0",
                      }}
                    />
                    <span style={{ fontSize: "0.7rem", color: "var(--text-subtle)" }}>
                      #{pt.attemptNumber}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {recommendations.length === 0 ? (
              <div className="alert alert-info">
                All topics are strong! Keep practicing with adaptive quizzes.
              </div>
            ) : (
              recommendations.map((rec) => (
                <div
                  key={rec.id}
                  className="card-subtle"
                  style={{
                    borderColor: rec.severity === "HIGH" ? "#fecaca" : "var(--border)",
                    background: rec.severity === "HIGH" ? "var(--red-soft)" : "var(--surface)",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span
                      className={`badge ${
                        rec.severity === "HIGH"
                          ? "badge-red"
                          : rec.severity === "MEDIUM"
                          ? "badge-amber"
                          : "badge-blue"
                      }`}
                    >
                      <AlertCircle size={12} /> #{rec.priority || 1}{" "}
                      {(rec.recommendationType || rec.severity).replace(/_/g, " ")}
                    </span>
                    <span className="badge badge-navy">Next Quiz: {rec.recommendedDifficulty}</span>
                  </div>

                  <p style={{ margin: "8px 0", fontSize: "0.88rem", fontWeight: 500 }}>
                    {rec.reason || rec.message}
                  </p>

                  {rec.evidenceSummary && (
                    <div style={{ fontSize: "0.76rem", color: "var(--text-subtle)", marginBottom: 6 }}>
                      Evidence: Mastery {rec.evidenceSummary.masteryScore}% • Attempts{" "}
                      {rec.evidenceSummary.attemptsCount} • Doubts {rec.evidenceSummary.doubtCount} •
                      Reads {rec.evidenceSummary.materialReads}
                    </div>
                  )}

                  {rec.prerequisiteWarning && (
                    <div style={{ fontSize: "0.78rem", color: "var(--amber)", marginBottom: 8 }}>
                      {rec.prerequisiteWarning}
                    </div>
                  )}

                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {rec.materialLink && (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() =>
                          onNavigateTarget
                            ? onNavigateTarget({
                                tab: "materials",
                                courseId,
                                topicId: rec.targetTopicId || rec.topicId,
                                materialId: rec.materialLink.materialId,
                              })
                            : onNavigateTab("materials")
                        }
                      >
                        <BookOpen size={13} /> Open {rec.materialLink.fileName}
                      </button>
                    )}
                    {rec.aiTutorLink && (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() =>
                          onNavigateTarget
                            ? onNavigateTarget({
                                tab: "assistant",
                                courseId,
                                topicId: rec.targetTopicId || rec.topicId,
                                suggestedPrompt: rec.aiTutorLink.suggestedPrompt,
                              })
                            : onNavigateTab("assistant")
                        }
                      >
                        <MessageSquare size={13} /> Ask AI Tutor
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() =>
                        onStartRecommendedQuiz(
                          rec.practiceQuizLink || {
                            topicId: rec.targetTopicId || rec.topicId,
                            difficulty: rec.recommendedDifficulty,
                          }
                        )
                      }
                    >
                      <PlayCircle size={13} /> Practice Quiz
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--navy)", display: "flex", alignItems: "center", gap: 7 }}>
            <Activity size={16} color="var(--blue)" /> Recent Learning Activity
          </h3>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {[
              { id: "ALL", label: "All" },
              { id: "QUIZ_ATTEMPT", label: "Quizzes" },
              { id: "MATERIAL_READ", label: "Materials" },
              { id: "AI_DOUBT", label: "Doubts" },
              { id: "AI_FOLLOW_UP", label: "Follow-ups" },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                className={`btn btn-sm ${activityFilter === f.id ? "btn-primary" : "btn-outline"}`}
                onClick={() => setActivityFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {visibleActivities.length === 0 ? (
          <p style={{ color: "var(--text-subtle)", fontSize: "0.86rem", margin: 0 }}>
            No recorded learning activities match this filter yet.
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {visibleActivities.map((act) => (
              <div
                key={act.id}
                className="card-subtle"
                style={{
                  padding: "8px 12px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 8,
                }}
              >
                <div>
                  <span className="badge badge-navy" style={{ marginRight: 8 }}>
                    {formatActivityLabel(act)}
                  </span>
                  <span style={{ fontWeight: 600, fontSize: "0.85rem" }}>
                    {topicNameById.get(act.topicId) || act.topicId}
                  </span>
                </div>
                <span style={{ fontSize: "0.75rem", color: "var(--text-subtle)" }}>
                  {act.createdAt ? new Date(act.createdAt).toLocaleString() : ""}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
