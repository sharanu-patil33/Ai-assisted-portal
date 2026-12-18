// client/src/dashboards/StudentAnalyticsSection.jsx
import React, { useState } from "react";
import { Printer, Filter, Flame } from "lucide-react";
import {
  LineTrendChart,
  VerticalBarChart,
  DoughnutChart,
  ActivitySeriesChart,
} from "../components/AnalyticsCharts";

export default function StudentAnalyticsSection({
  dashboard,
  overview,
  filterTopicId,
  filterFromDate,
  filterToDate,
  onChangeTopicId,
  onChangeFromDate,
  onChangeToDate,
  onApplyFilters,
  onResetFilters,
}) {
  const [activityWindowMode, setActivityWindowMode] = useState("daily14d");

  const consistency = dashboard.studyConsistency || {};
  const quizStats = dashboard.quizAnalytics || {};
  const matCoverage = dashboard.materialCoverage || {};
  const moderateCount = (dashboard.topicMastery || []).filter(
    (t) => t.classification === "moderate"
  ).length;
  const notStartedCount = dashboard.topicsNotStartedCount || 0;

  const lineTrendData = (dashboard.scoreTrend || []).map((pt) => ({
    ...pt,
    label: `#${pt.attemptNumber}`,
    detail: `${pt.topicTitle || pt.topicId} • ${pt.difficulty || "medium"}`,
  }));
  const difficultyBars = (quizStats.difficultyBreakdown || []).map((d) => ({
    key: d.difficulty,
    label: `${d.difficulty.toUpperCase()} (${d.attempts} attempts)`,
    shortLabel: d.difficulty.toUpperCase(),
    value: d.accuracyPercent ?? 0,
    detail: `${d.correctAnswers}/${d.totalQuestions} correct`,
    color:
      d.difficulty === "hard"
        ? "#0f172a"
        : d.difficulty === "medium"
        ? "#2563eb"
        : "#15803d",
  }));

  return (
    <>
      <div className="print-only-header">
        <h2 style={{ margin: 0 }}>
          Student Learning Analytics Report — {dashboard.courseCode}: {dashboard.courseTitle}
        </h2>
        <div style={{ fontSize: "0.85rem", color: "#475569", marginTop: 4 }}>
          Generated {new Date().toLocaleString()}
        </div>
      </div>

      {overview && (overview.courses || []).length > 0 && (
        <div className="card-subtle" style={{ padding: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 8 }}>
            <strong style={{ fontSize: "0.92rem", color: "var(--navy)" }}>
              Cross-Course Learning Overview ({overview.totalCoursesEnrolled} Enrolled Course
              {overview.totalCoursesEnrolled === 1 ? "" : "s"})
            </strong>
            <div style={{ display: "flex", gap: 12, fontSize: "0.82rem", color: "var(--text-muted)", flexWrap: "wrap" }}>
              <span>Overall Completion: <strong>{overview.overallCompletionPercent}%</strong></span>
              <span>Overall Quiz Avg: <strong>{overview.overallAvgQuizScore}%</strong></span>
              <span>Total Attempts: <strong>{overview.totalAttempts}</strong></span>
              <span>All-Course Active Days (30d): <strong>{overview.studyConsistency?.activeDaysLast30 || 0}</strong></span>
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {overview.courses.map((c) => (
              <div key={c.courseId} className="badge badge-navy" style={{ padding: "5px 10px" }}>
                {c.courseCode}: {c.progressPercent}% topics • {c.avgQuizScore}% quiz avg
              </div>
            ))}
          </div>
        </div>
      )}

      <form className="filter-bar no-print" onSubmit={onApplyFilters}>
        <div className="filter-field" style={{ flex: 1 }}>
          <label>Topic Filter</label>
          <select
            className="select"
            value={filterTopicId}
            onChange={(e) => onChangeTopicId(e.target.value)}
          >
            <option value="">All Topics</option>
            {(dashboard.availableTopics || []).map((tp) => (
              <option key={tp.topicId} value={tp.topicId}>
                {tp.title}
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
            onChange={(e) => onChangeFromDate(e.target.value)}
          />
        </div>
        <div className="filter-field">
          <label>To Date</label>
          <input
            type="date"
            className="input"
            value={filterToDate}
            onChange={(e) => onChangeToDate(e.target.value)}
          />
        </div>
        <button type="submit" className="btn btn-primary btn-sm">
          <Filter size={14} /> Apply
        </button>
        <button type="button" className="btn btn-outline btn-sm" onClick={onResetFilters}>
          Reset
        </button>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => window.print()}>
          <Printer size={14} /> Print PDF Report
        </button>
      </form>

      <div className="grid-4">
        <div className="card">
          <div style={{ fontSize: "0.78rem", color: "var(--text-subtle)", fontWeight: 600 }}>
            OVERALL PROGRESS
          </div>
          <div style={{ fontSize: "1.65rem", fontWeight: 700, color: "var(--navy)", margin: "4px 0" }}>
            {dashboard.overallProgress}%
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${dashboard.overallProgress}%`, background: "var(--blue)" }}
            />
          </div>
          <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: 6 }}>
            {dashboard.completedTopics} done • {dashboard.topicsInProgressCount || 0} active • {notStartedCount} not started
          </div>
        </div>

        <div className="card">
          <div style={{ fontSize: "0.78rem", color: "var(--text-subtle)", fontWeight: 600 }}>
            QUIZ PERFORMANCE
          </div>
          <div style={{ fontSize: "1.65rem", fontWeight: 700, color: "var(--navy)", margin: "4px 0" }}>
            {dashboard.avgQuizScore}%
          </div>
          <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
            {quizStats.totalCorrect ?? 0}/{quizStats.totalAnswered ?? 0} answers correct ({dashboard.totalAttempts} attempts)
          </div>
        </div>

        <div className="card">
          <div style={{ fontSize: "0.78rem", color: "var(--text-subtle)", fontWeight: 600 }}>
            STUDY CONSISTENCY
          </div>
          <div style={{ fontSize: "1.65rem", fontWeight: 700, color: "var(--blue)", margin: "4px 0", display: "flex", alignItems: "center", gap: 6 }}>
            <Flame size={20} color="#d97706" /> {consistency.currentStreakDays || 0}d streak
          </div>
          <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
            {consistency.activeDaysLast7 || 0}/7d active • {consistency.activeDaysLast30 || 0}/30d active
          </div>
        </div>

        <div className="card">
          <div style={{ fontSize: "0.78rem", color: "var(--text-subtle)", fontWeight: 600 }}>
            MATERIAL COVERAGE & RISK
          </div>
          <div style={{ fontSize: "1.65rem", fontWeight: 700, color: "var(--green)", margin: "4px 0" }}>
            {matCoverage.readCount || 0}/{matCoverage.totalMaterials || 0}
          </div>
          <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
            Materials read ({matCoverage.coveragePercent || 0}%) • Weak topics: <strong>{dashboard.weakAreas.length}</strong>
          </div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3 style={{ margin: "0 0 10px", fontSize: "0.98rem", color: "var(--navy)" }}>
            Quiz Score Trajectory
          </h3>
          <LineTrendChart
            data={lineTrendData}
            valueKey="scorePercent"
            labelKey="label"
            detailKey="detail"
            emptyText="Complete a quiz in this course to plot your score trend."
          />
        </div>

        <div className="card">
          <h3 style={{ margin: "0 0 10px", fontSize: "0.98rem", color: "var(--navy)" }}>
            Topic Mastery Distribution
          </h3>
          <DoughnutChart
            centerValue={`${dashboard.totalTopics}`}
            centerLabel="Topics"
            segments={[
              { label: "Strong (>=75%)", value: dashboard.strongAreas.length, color: "#15803d" },
              { label: "Moderate (50-74%)", value: moderateCount, color: "#d97706" },
              { label: "Weak (<50%)", value: dashboard.weakAreas.length, color: "#b91c1c" },
              { label: "Not Started", value: notStartedCount, color: "#94a3b8" },
            ]}
            emptyText="No topics defined in this course filter."
          />
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3 style={{ margin: "0 0 10px", fontSize: "0.98rem", color: "var(--navy)" }}>
            Accuracy by Quiz Difficulty
          </h3>
          <VerticalBarChart
            items={difficultyBars}
            maxVal={100}
            suffix="%"
            emptyText="No graded quiz attempts match the current filter."
          />
        </div>

        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
            <h3 style={{ margin: 0, fontSize: "0.98rem", color: "var(--navy)" }}>
              Activity Frequency (Timestamped Events)
            </h3>
            <div style={{ display: "flex", gap: 6 }} className="no-print">
              <button
                type="button"
                className={`btn btn-sm ${activityWindowMode === "daily14d" ? "btn-primary" : "btn-outline"}`}
                onClick={() => setActivityWindowMode("daily14d")}
              >
                14 Days
              </button>
              <button
                type="button"
                className={`btn btn-sm ${activityWindowMode === "weekly4w" ? "btn-primary" : "btn-outline"}`}
                onClick={() => setActivityWindowMode("weekly4w")}
              >
                4 Weeks
              </button>
            </div>
          </div>
          <ActivitySeriesChart
            series={
              activityWindowMode === "weekly4w"
                ? dashboard.activityTrends?.weekly4w || []
                : dashboard.activityTrends?.daily14d || []
            }
          />
        </div>
      </div>
    </>
  );
}
