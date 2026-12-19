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
import { Badge, Button, Card, EmptyState, ProgressBar } from "../components/ui";

function getClassificationBadge(cls) {
  if (cls === "strong") return "badge badge-green";
  if (cls === "moderate") return "badge badge-amber";
  if (cls === "weak") return "badge badge-red";
  return "badge badge-neutral";
}

function getBarColor(cls) {
  if (cls === "strong") return "var(--green)";
  if (cls === "moderate") return "#B45309";
  if (cls === "weak") return "var(--red)";
  return "#A3A3A3";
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
        <Card>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, gap: 8, flexWrap: "wrap" }}>
            <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--text)" }}>
              Topic Mastery Breakdown
            </h3>
            <span
              title="Mastery = clamp(0, 100, round(0.90 × 14-day Quiz Accuracy + 0.10 × Material Engagement × 10 + Learning Trend [-8..+8] − AI Doubt Penalty [0..15])). AI follow-ups do not add doubt penalty."
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                fontSize: "0.75rem",
                color: "var(--text-secondary)",
                cursor: "help",
              }}
            >
              <Info size={13} /> Formula v2.0
            </span>
          </div>
          {dashboard.topicMastery.length === 0 ? (
            <EmptyState
              title="No topics defined yet"
              description="Topics will appear here once your instructor adds them to the course."
            />
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {dashboard.topicMastery.map((t) => {
                const isOpen = Boolean(expandedTopicIds[t.topicId]);
                const fb = t.factorBreakdown;
                return (
                  <Card subtle key={t.topicId} style={{ padding: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>{t.topicTitle}</div>
                        <div style={{ fontSize: "0.76rem", color: "var(--text-secondary)" }}>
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
                      <div className="row" style={{ gap: 8 }}>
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
                          aria-label={`Inspect mastery factors for ${t.topicTitle}`}
                        >
                          {isOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        </button>
                      </div>
                    </div>
                    <div style={{ marginTop: 8 }}>
                      <ProgressBar value={t.masteryScore} color={getBarColor(t.classification)} />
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
                  </Card>
                );
              })}
            </div>
          )}
        </Card>

        <Card>
          <h3 style={{ margin: "0 0 12px", fontSize: "1rem", color: "var(--text)", display: "flex", alignItems: "center", gap: 7 }}>
            <TrendingUp size={17} color="var(--primary)" /> Personalized Recommendations
          </h3>

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {recommendations.length === 0 ? (
              <div className="alert alert-info">
                All topics are strong! Keep practicing with adaptive quizzes.
              </div>
            ) : (
              recommendations.map((rec) => (
                <Card
                  subtle
                  key={rec.id}
                  style={{
                    borderColor: rec.severity === "HIGH" ? "var(--red-border)" : "var(--border)",
                    background: rec.severity === "HIGH" ? "var(--red-soft)" : "var(--surface-muted)",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <Badge
                      tone={
                        rec.severity === "HIGH"
                          ? "danger"
                          : rec.severity === "MEDIUM"
                          ? "warning"
                          : "burgundy"
                      }
                    >
                      <AlertCircle size={12} /> #{rec.priority || 1}{" "}
                      {(rec.recommendationType || rec.severity).replace(/_/g, " ")}
                    </Badge>
                    <Badge tone="neutral">Next Quiz: {rec.recommendedDifficulty}</Badge>
                  </div>

                  <p style={{ margin: "8px 0", fontSize: "0.88rem", fontWeight: 500 }}>
                    {rec.reason || rec.message}
                  </p>

                  {rec.evidenceSummary && (
                    <div style={{ fontSize: "0.76rem", color: "var(--text-secondary)", marginBottom: 6 }}>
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

                  <div className="row wrap" style={{ gap: 8 }}>
                    {rec.materialLink && (
                      <Button
                        variant="outline"
                        size="sm"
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
                      </Button>
                    )}
                    {rec.aiTutorLink && (
                      <Button
                        variant="outline"
                        size="sm"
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
                      </Button>
                    )}
                    <Button
                      size="sm"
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
                    </Button>
                  </div>
                </Card>
              ))
            )}
          </div>
        </Card>
      </div>

      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--text)", display: "flex", alignItems: "center", gap: 7 }}>
            <Activity size={16} color="var(--primary)" /> Recent Learning Activity
          </h3>
          <div className="row wrap" style={{ gap: 6 }}>
            {[
              { id: "ALL", label: "All" },
              { id: "QUIZ_ATTEMPT", label: "Quizzes" },
              { id: "MATERIAL_READ", label: "Materials" },
              { id: "AI_DOUBT", label: "Doubts" },
              { id: "AI_FOLLOW_UP", label: "Follow-ups" },
            ].map((f) => (
              <Button
                key={f.id}
                variant={activityFilter === f.id ? "primary" : "outline"}
                size="sm"
                onClick={() => setActivityFilter(f.id)}
              >
                {f.label}
              </Button>
            ))}
          </div>
        </div>

        {visibleActivities.length === 0 ? (
          <EmptyState
            title="No learning activities found"
            description="Complete a quiz, study course notes, or ask a question in the AI assistant."
          />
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
                  <Badge tone="neutral" style={{ marginRight: 8 }}>
                    {formatActivityLabel(act)}
                  </Badge>
                  <span style={{ fontWeight: 600, fontSize: "0.85rem" }}>
                    {topicNameById.get(act.topicId) || act.topicId}
                  </span>
                </div>
                <span style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>
                  {act.createdAt ? new Date(act.createdAt).toLocaleString() : ""}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}
