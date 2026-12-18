// client/src/dashboards/TeacherAnalyticsChartsSection.jsx
import React from "react";
import { Download, AlertTriangle, Printer, Filter } from "lucide-react";
import {
  LineTrendChart,
  VerticalBarChart,
  DoughnutChart,
} from "../components/AnalyticsCharts";

export default function TeacherAnalyticsChartsSection({
  dashboard,
  filterTopicId,
  filterStudentId,
  filterFromDate,
  filterToDate,
  onChangeTopicId,
  onChangeStudentId,
  onChangeFromDate,
  onChangeToDate,
  onApplyFilters,
  onResetFilters,
  onExportCsv,
}) {
  const distEntries = Object.entries(dashboard.scoreDistribution || {});
  const distBars = distEntries.map(([bucket, count]) => ({
    key: bucket,
    label: `${bucket}% score band`,
    shortLabel: `${bucket}%`,
    value: count,
    color:
      bucket === "0-39"
        ? "#b91c1c"
        : bucket === "40-59"
        ? "#d97706"
        : bucket === "60-79"
        ? "#2563eb"
        : "#15803d",
  }));
  const onTrackCount = Math.max(
    0,
    (dashboard.studentPerformanceTable || []).length - (dashboard.studentsNeedingAttention || []).length
  );

  return (
    <>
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
          <button type="button" className="btn btn-outline btn-sm" onClick={() => onExportCsv("topics")}>
            <Download size={14} /> Topics CSV
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => onExportCsv("students")}>
            <Download size={14} /> Students CSV
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => window.print()}>
            <Printer size={14} /> Print PDF Report
          </button>
        </div>
      </div>

      <form className="filter-bar no-print" onSubmit={onApplyFilters}>
        <div className="filter-field" style={{ flex: 1 }}>
          <label>Topic Filter</label>
          <select
            className="select"
            value={filterTopicId}
            onChange={(e) => onChangeTopicId(e.target.value)}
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
            onChange={(e) => onChangeStudentId(e.target.value)}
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
    </>
  );
}
