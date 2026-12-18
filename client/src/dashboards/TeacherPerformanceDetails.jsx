// client/src/dashboards/TeacherPerformanceDetails.jsx
import React, { useState } from "react";
import { AlertTriangle, Plus, Users, HelpCircle, BookOpen } from "lucide-react";

export default function TeacherPerformanceDetails({
  course,
  dashboard,
  onAddTopic,
}) {
  const [unitTitle, setUnitTitle] = useState("");
  const [topicTitle, setTopicTitle] = useState("");
  const [prerequisiteIds, setPrerequisiteIds] = useState([]);

  async function handleSubmitTopic(e) {
    e.preventDefault();
    const ok = await onAddTopic({
      unitTitle: unitTitle.trim() || undefined,
      topicTitle: topicTitle.trim(),
      prerequisiteTopicIds: prerequisiteIds,
    });
    if (ok) {
      setTopicTitle("");
      setUnitTitle("");
      setPrerequisiteIds([]);
    }
  }

  return (
    <>
      <div className="grid-2">
        <div className="card">
          <h3 style={{ margin: "0 0 12px", fontSize: "1rem", color: "var(--navy)", display: "flex", alignItems: "center", gap: 7 }}>
            <AlertTriangle size={17} color="#d97706" /> Topic Difficulty & Concept Gaps
          </h3>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {(dashboard.difficultyGaps || []).map((gap) => (
              <div key={gap.topicId} className="card-subtle" style={{ padding: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <strong style={{ fontSize: "0.9rem" }}>{gap.topicTitle}</strong>
                  <div style={{ display: "flex", gap: 6 }}>
                    <span
                      className={`badge ${
                        gap.severity === "high"
                          ? "badge-red"
                          : gap.severity === "moderate" || gap.severity === "watch"
                          ? "badge-amber"
                          : "badge-green"
                      }`}
                    >
                      {gap.severity}
                    </span>
                    {gap.sampleConfidence === "low_sample" && (
                      <span className="badge badge-navy">Low sample</span>
                    )}
                  </div>
                </div>
                <div style={{ fontSize: "0.78rem", color: "var(--text-subtle)", marginTop: 6 }}>
                  <strong>Measured Facts:</strong> {gap.measuredFacts}
                </div>
                <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 4 }}>
                  <strong>Inferred Insight:</strong> {gap.inferredInsight}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <h3 style={{ margin: "0 0 12px", fontSize: "1rem", color: "var(--navy)", display: "flex", alignItems: "center", gap: 7 }}>
            <HelpCircle size={17} color="var(--blue)" /> Most-Asked Doubts & Material Reach
          </h3>
          {dashboard.mostAskedDoubts.length === 0 ? (
            <p style={{ color: "var(--text-subtle)", fontSize: "0.88rem", margin: "0 0 12px" }}>
              No AI doubts logged yet.
            </p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 14 }}>
              {dashboard.mostAskedDoubts.map((d) => (
                <div
                  key={d.topicId}
                  className="card-subtle"
                  style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: 10 }}
                >
                  <span style={{ fontWeight: 600, fontSize: "0.88rem" }}>{d.topicTitle}</span>
                  <span className="badge badge-amber">{d.doubtCount} doubts</span>
                </div>
              ))}
            </div>
          )}

          <h4 style={{ margin: "12px 0 8px", fontSize: "0.9rem", color: "var(--navy)", display: "flex", alignItems: "center", gap: 6 }}>
            <BookOpen size={15} color="var(--blue)" /> Material Engagement Effectiveness
          </h4>
          {(dashboard.materialEffectiveness || []).length === 0 ? (
            <p style={{ color: "var(--text-subtle)", fontSize: "0.85rem", margin: 0 }}>
              No visible materials uploaded yet.
            </p>
          ) : (
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Material</th>
                    <th>Reads</th>
                    <th>Readers</th>
                    <th>Topic Avg</th>
                  </tr>
                </thead>
                <tbody>
                  {dashboard.materialEffectiveness.map((m) => (
                    <tr key={m.materialId}>
                      <td style={{ fontWeight: 600 }}>{m.title}</td>
                      <td>{m.readsCount}</td>
                      <td>{m.uniqueReadersCount}</td>
                      <td>{m.topicAverageScore === null ? "—" : `${m.topicAverageScore}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <h3 style={{ margin: "0 0 12px", fontSize: "1rem", color: "var(--navy)" }}>
          Topic-Wise Class Performance
        </h3>
        <div className="table-responsive">
          <table className="table">
            <thead>
              <tr>
                <th>Topic</th>
                <th>Unit</th>
                <th>Attempts</th>
                <th>Students</th>
                <th>Average</th>
                <th>AI Doubts</th>
                <th>Confidence</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {dashboard.topicPerformance.map((t) => (
                <tr key={t.topicId}>
                  <td style={{ fontWeight: 600 }}>{t.topicTitle}</td>
                  <td>{t.unitTitle}</td>
                  <td>{t.attemptsCount}</td>
                  <td>{t.distinctStudentsCount ?? "—"}</td>
                  <td>{t.averageScore === null ? "—" : `${t.averageScore}%`}</td>
                  <td>{t.doubtCount}</td>
                  <td>
                    <span className={`badge ${t.sampleConfidence === "sufficient" ? "badge-green" : "badge-navy"}`}>
                      {t.sampleConfidence === "sufficient" ? "sufficient" : "low sample"}
                    </span>
                  </td>
                  <td>
                    <span className={`badge ${t.struggling ? "badge-red" : "badge-green"}`}>
                      {t.struggling ? "Struggling" : "On Track"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3 style={{ margin: "0 0 12px", fontSize: "1rem", color: "var(--navy)", display: "flex", alignItems: "center", gap: 7 }}>
          <Users size={17} color="var(--blue)" /> Enrolled Student Performance Roster (
          {(dashboard.studentPerformanceTable || []).length})
        </h3>
        {(dashboard.studentPerformanceTable || []).length === 0 ? (
          <p style={{ color: "var(--text-subtle)", fontSize: "0.88rem", margin: 0 }}>
            No enrolled students match the current filter.
          </p>
        ) : (
          <div className="table-responsive">
            <table className="table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Quiz Avg</th>
                  <th>Mastery Avg</th>
                  <th>Attempts</th>
                  <th>Completed</th>
                  <th>Weak Topics</th>
                  <th>Last Active</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.studentPerformanceTable.map((s) => (
                  <tr key={s.studentId}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{s.studentName}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-subtle)" }}>{s.studentEmail}</div>
                    </td>
                    <td>
                      <span className={`badge ${s.avgScore >= 75 ? "badge-green" : s.avgScore >= 50 || s.attemptsCount === 0 ? "badge-navy" : "badge-red"}`}>
                        {s.attemptsCount > 0 ? `${s.avgScore}%` : "No quizzes"}
                      </span>
                    </td>
                    <td>{s.overallMastery}%</td>
                    <td>{s.attemptsCount}</td>
                    <td>{s.completedTopics}</td>
                    <td>
                      {s.weakTopicTitles.length > 0 ? (
                        <span className="badge badge-red">{s.weakTopicTitles.join(", ")}</span>
                      ) : (
                        <span className="badge badge-green">None</span>
                      )}
                    </td>
                    <td style={{ fontSize: "0.78rem", color: "var(--text-subtle)" }}>
                      {s.lastActiveAt ? new Date(s.lastActiveAt).toLocaleDateString() : "Never"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <form className="card no-print" onSubmit={handleSubmitTopic}>
        <h3 style={{ margin: "0 0 10px", fontSize: "0.96rem", color: "var(--navy)" }}>
          Add Syllabus Topic to {course.code}
        </h3>
        <div className="grid-3" style={{ alignItems: "end" }}>
          <div>
            <label className="label">Unit Title (optional)</label>
            <input
              className="input"
              placeholder="e.g. Unit 3: Multithreading"
              value={unitTitle}
              onChange={(e) => setUnitTitle(e.target.value)}
            />
          </div>
          <div>
            <label className="label">Topic Title</label>
            <input
              className="input"
              placeholder="e.g. Synchronization & Locks"
              value={topicTitle}
              onChange={(e) => setTopicTitle(e.target.value)}
              required
            />
          </div>
          {(course.units || []).flatMap((u) => u.topics || []).length > 0 && (
            <div>
              <label className="label">Prerequisite Topics (optional)</label>
              <select
                multiple
                className="select"
                style={{ minHeight: 74 }}
                value={prerequisiteIds}
                onChange={(e) =>
                  setPrerequisiteIds(Array.from(e.target.selectedOptions, (o) => o.value))
                }
              >
                {(course.units || [])
                  .flatMap((u) => u.topics || [])
                  .map((tp) => (
                    <option key={tp.id} value={tp.id}>
                      {tp.title}
                    </option>
                  ))}
              </select>
            </div>
          )}
          <button type="submit" className="btn btn-primary">
            <Plus size={15} /> Add Topic
          </button>
        </div>
      </form>
    </>
  );
}
