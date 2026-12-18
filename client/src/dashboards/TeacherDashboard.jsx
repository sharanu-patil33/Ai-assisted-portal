// client/src/dashboards/TeacherDashboard.jsx
// FR-04, FR-22, FR-23: Class average, score distribution, topic performance,
// struggling topic alerts, students needing attention, most-asked doubts, CSV export, and topic creation.

import React, { useEffect, useRef, useState } from "react";
import { Download, AlertTriangle, Plus, Users, HelpCircle, Printer, Filter, BookOpen } from "lucide-react";
import { analyticsApi, coursesApi } from "../services/platformService";
import { getFriendlyErrorMessage } from "../services/errorMessages";
import {
  LineTrendChart,
  VerticalBarChart,
  DoughnutChart,
} from "../components/AnalyticsCharts";

export default function TeacherDashboard({ course, refreshKey, onCourseUpdated }) {
  const [dashboard, setDashboard] = useState(null);
  const [error, setError] = useState("");
  const [unitTitle, setUnitTitle] = useState("");
  const [topicTitle, setTopicTitle] = useState("");
  const [prerequisiteIds, setPrerequisiteIds] = useState([]);
  const [notice, setNotice] = useState("");
  const [filterTopicId, setFilterTopicId] = useState("");
  const [filterStudentId, setFilterStudentId] = useState("");
  const [filterFromDate, setFilterFromDate] = useState("");
  const [filterToDate, setFilterToDate] = useState("");
  const [appliedFilters, setAppliedFilters] = useState({});
  const lastCourseIdRef = useRef(course.id);

  useEffect(() => {
    let active = true;
    const switchedCourse = lastCourseIdRef.current !== course.id;
    let effectiveFilters = appliedFilters;
    if (switchedCourse) {
      lastCourseIdRef.current = course.id;
      setFilterTopicId("");
      setFilterStudentId("");
      setFilterFromDate("");
      setFilterToDate("");
      if (Object.keys(appliedFilters).length > 0) {
        setAppliedFilters({});
        return () => {
          active = false;
        };
      }
      effectiveFilters = {};
    }

    async function load() {
      setError("");
      try {
        const res = await analyticsApi.teacherDashboard(course.id, effectiveFilters);
        if (active) setDashboard(res.dashboard);
      } catch (err) {
        if (active) setError(getFriendlyErrorMessage(err, "analytics"));
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [course.id, refreshKey, appliedFilters]);

  function handleApplyFilters(e) {
    e.preventDefault();
    setAppliedFilters({
      ...(filterTopicId ? { topicId: filterTopicId } : {}),
      ...(filterStudentId ? { studentId: filterStudentId } : {}),
      ...(filterFromDate ? { fromDate: filterFromDate } : {}),
      ...(filterToDate ? { toDate: filterToDate } : {}),
    });
  }

  function handleResetFilters() {
    setFilterTopicId("");
    setFilterStudentId("");
    setFilterFromDate("");
    setFilterToDate("");
    setAppliedFilters({});
  }

  async function handleExportCsv(section = "topics") {
    try {
      const csv = await analyticsApi.exportCsv(course.id, { ...appliedFilters, section });
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download =
        section === "students"
          ? `${course.code}_students_analytics.csv`
          : `${course.code}_analytics.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "analytics"));
    }
  }

  async function handleAddTopic(e) {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      await coursesApi.addTopic(course.id, {
        unitTitle: unitTitle.trim() || undefined,
        topicTitle: topicTitle.trim(),
        prerequisiteTopicIds: prerequisiteIds,
      });
      setNotice(`Added topic "${topicTitle.trim()}" to ${course.code}.`);
      setTopicTitle("");
      setUnitTitle("");
      setPrerequisiteIds([]);
      if (onCourseUpdated) onCourseUpdated();
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "course"));
    }
  }

  if (error) return <div className="alert alert-error">{error}</div>;
  if (!dashboard) return <div className="card">Loading class analytics...</div>;

  const distEntries = Object.entries(dashboard.scoreDistribution || {});
  const distBars = distEntries.map(([bucket, count]) => ({
    key: bucket,
    label: `${bucket}% score band`,
    shortLabel: `${bucket}%`,
    value: count,
    color: bucket === "0-39" ? "#b91c1c" : bucket === "40-59" ? "#d97706" : bucket === "60-79" ? "#2563eb" : "#15803d",
  }));
  const onTrackCount = Math.max(
    0,
    (dashboard.studentPerformanceTable || []).length - (dashboard.studentsNeedingAttention || []).length
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {notice && <div className="alert alert-info">{notice}</div>}

      <div className="print-only-header">
        <h2 style={{ margin: 0 }}>
          Teacher Course Analytics Report — {dashboard.courseCode}: {dashboard.courseTitle}
        </h2>
        <div style={{ fontSize: "0.85rem", color: "#475569", marginTop: 4 }}>
          Generated {new Date().toLocaleString()}
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: "1.12rem", color: "var(--navy)" }}>
            Class Performance — {dashboard.courseCode}: {dashboard.courseTitle}
          </h2>
          <div style={{ fontSize: "0.84rem", color: "var(--text-subtle)" }}>
            Cohort mastery, topic gaps, material reach, and student support diagnostics
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }} className="no-print">
          <button type="button" className="btn btn-outline btn-sm" onClick={() => handleExportCsv("topics")}>
            <Download size={14} /> Topics CSV
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => handleExportCsv("students")}>
            <Download size={14} /> Students CSV
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => window.print()}>
            <Printer size={14} /> Print PDF Report
          </button>
        </div>
      </div>

      <form className="filter-bar no-print" onSubmit={handleApplyFilters}>
        <div className="filter-field" style={{ flex: 1 }}>
          <label>Topic Filter</label>
          <select
            className="select"
            value={filterTopicId}
            onChange={(e) => setFilterTopicId(e.target.value)}
          >
            <option value="">All Course Topics</option>
            {(dashboard.availableTopics || []).map((tp) => (
              <option key={tp.topicId} value={tp.topicId}>
                {tp.title}
              </option>
            ))}
          </select>
        </div>
        <div className="filter-field" style={{ flex: 1 }}>
          <label>Student Filter</label>
          <select
            className="select"
            value={filterStudentId}
            onChange={(e) => setFilterStudentId(e.target.value)}
          >
            <option value="">All Enrolled Students</option>
            {(dashboard.availableStudents || []).map((st) => (
              <option key={st.studentId} value={st.studentId}>
                {st.studentName}
              </option>
            ))}
          </select>
        </div>
        <div className="filter-field">
          <label>From Date</label>
          <input
            type="date"
            className="input"
            value={filterFromDate}
            onChange={(e) => setFilterFromDate(e.target.value)}
          />
        </div>
        <div className="filter-field">
          <label>To Date</label>
          <input
            type="date"
            className="input"
            value={filterToDate}
            onChange={(e) => setFilterToDate(e.target.value)}
          />
        </div>
        <button type="submit" className="btn btn-primary btn-sm">
          <Filter size={14} /> Apply
        </button>
        <button type="button" className="btn btn-outline btn-sm" onClick={handleResetFilters}>
          Reset
        </button>
      </form>

      {dashboard.strugglingTopics.length > 0 && (
        <div className="alert alert-warning" style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <AlertTriangle size={18} />
          <div>
            <strong>Struggling Topic Alert:</strong>{" "}
            {dashboard.strugglingTopics
              .map(
                (t) =>
                  `${t.topicTitle} (${t.lowScorePercent}% low scores${
                    t.sampleConfidence === "low_sample" ? " • Low sample" : ""
                  })`
              )
              .join("; ")}
          </div>
        </div>
      )}

      <div className="grid-4">
        <div className="card">
          <div style={{ fontSize: "0.78rem", color: "var(--text-subtle)", fontWeight: 600 }}>
            ENROLLED / ACTIVE
          </div>
          <div style={{ fontSize: "1.65rem", fontWeight: 700, color: "var(--navy)", marginTop: 4 }}>
            {dashboard.enrolledStudents}{" "}
            <span style={{ fontSize: "0.95rem", color: "var(--text-muted)", fontWeight: 500 }}>
              ({dashboard.activeStudentsCount ?? 0} active)
            </span>
          </div>
        </div>
        <div className="card">
          <div style={{ fontSize: "0.78rem", color: "var(--text-subtle)", fontWeight: 600 }}>
            CLASS AVERAGE / MASTERY
          </div>
          <div style={{ fontSize: "1.65rem", fontWeight: 700, color: "var(--blue)", marginTop: 4 }}>
            {dashboard.classAverage}%{" "}
            <span style={{ fontSize: "0.95rem", color: "var(--text-muted)", fontWeight: 500 }}>
              ({dashboard.classMasteryAverage ?? 0}% mastery)
            </span>
          </div>
        </div>
        <div className="card">
          <div style={{ fontSize: "0.78rem", color: "var(--text-subtle)", fontWeight: 600 }}>
            QUIZ PARTICIPATION
          </div>
          <div style={{ fontSize: "1.65rem", fontWeight: 700, color: "var(--navy)", marginTop: 4 }}>
            {dashboard.quizParticipationPercent ?? 0}%{" "}
            <span style={{ fontSize: "0.95rem", color: "var(--text-muted)", fontWeight: 500 }}>
              ({dashboard.totalAttempts} attempts)
            </span>
          </div>
        </div>
        <div className="card">
          <div style={{ fontSize: "0.78rem", color: "var(--text-subtle)", fontWeight: 600 }}>
            NEEDING ATTENTION
          </div>
          <div style={{ fontSize: "1.65rem", fontWeight: 700, color: "var(--red)", marginTop: 4 }}>
            {dashboard.lowMasteryStudentsCount ?? dashboard.studentsNeedingAttention.length}
          </div>
        </div>
      </div>

      <div className="grid-3">
        <div className="card">
          <h3 style={{ margin: "0 0 10px", fontSize: "0.98rem", color: "var(--navy)" }}>
            Score Distribution
          </h3>
          <VerticalBarChart
            items={distBars}
            emptyText="No quiz scores recorded yet."
          />
        </div>

        <div className="card">
          <h3 style={{ margin: "0 0 10px", fontSize: "0.98rem", color: "var(--navy)" }}>
            Class Score Trend Over Time
          </h3>
          <LineTrendChart
            data={dashboard.classTrendSeries || []}
            valueKey="averageScore"
            labelKey="label"
            detailKey="attemptsCount"
            emptyText="No daily quiz series available yet."
          />
        </div>

        <div className="card">
          <h3 style={{ margin: "0 0 10px", fontSize: "0.98rem", color: "var(--navy)" }}>
            Student Readiness Split
          </h3>
          <DoughnutChart
            centerValue={`${(dashboard.studentPerformanceTable || []).length}`}
            centerLabel="Students"
            segments={[
              { label: "On Track", value: onTrackCount, color: "#15803d" },
              {
                label: "Needs Attention",
                value: dashboard.studentsNeedingAttention.length,
                color: "#b91c1c",
              },
            ]}
            emptyText="No students enrolled in this course."
          />
        </div>
      </div>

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

      <form className="card no-print" onSubmit={handleAddTopic}>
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
    </div>
  );
}

