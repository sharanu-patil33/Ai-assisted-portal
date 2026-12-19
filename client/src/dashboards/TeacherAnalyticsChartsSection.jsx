// client/src/dashboards/TeacherAnalyticsChartsSection.jsx
import React from "react";
import { Download, AlertTriangle, Printer, Filter } from "lucide-react";
import { Button, Card } from "../components/ui";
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
        ? "#B91C1C"
        : bucket === "40-59"
        ? "#B45309"
        : bucket === "60-79"
        ? "#762F3D"
        : "#15803D",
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
        <div style={{ fontSize: "0.85rem", color: "#525252", marginTop: 4 }}>
          Generated {new Date().toLocaleString()}
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: "1.12rem", color: "var(--text)" }}>
            Class Performance — {dashboard.courseCode}: {dashboard.courseTitle}
          </h2>
          <div style={{ fontSize: "0.84rem", color: "var(--text-secondary)" }}>
            Cohort mastery, topic gaps, material reach, and student support diagnostics
          </div>
        </div>
        <div className="row wrap no-print" style={{ gap: 8 }}>
          <Button variant="outline" size="sm" onClick={() => onExportCsv("topics")}>
            <Download size={14} /> Topics CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => onExportCsv("students")}>
            <Download size={14} /> Students CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer size={14} /> Print PDF Report
          </Button>
        </div>
      </div>

      <form className="filter-bar no-print" onSubmit={onApplyFilters}>
        <div className="filter-field" style={{ flex: 1 }}>
          <label htmlFor="teacher-topic-filter">Topic Filter</label>
          <select
            id="teacher-topic-filter"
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
          <label htmlFor="teacher-student-filter">Student Filter</label>
          <select
            id="teacher-student-filter"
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
          <label htmlFor="teacher-from-date">From Date</label>
          <input
            id="teacher-from-date"
            type="date"
            className="input"
            value={filterFromDate}
            onChange={(e) => onChangeFromDate(e.target.value)}
          />
        </div>
        <div className="filter-field">
          <label htmlFor="teacher-to-date">To Date</label>
          <input
            id="teacher-to-date"
            type="date"
            className="input"
            value={filterToDate}
            onChange={(e) => onChangeToDate(e.target.value)}
          />
        </div>
        <Button type="submit" size="sm">
          <Filter size={14} /> Apply
        </Button>
        <Button variant="outline" size="sm" onClick={onResetFilters}>
          Reset
        </Button>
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
        <Card>
          <div style={{ fontSize: "0.76rem", color: "var(--text-secondary)", fontWeight: 600 }}>
            ENROLLED / ACTIVE
          </div>
          <div style={{ fontSize: "1.65rem", fontWeight: 700, color: "var(--text)", marginTop: 4 }}>
            {dashboard.enrolledStudents}{" "}
            <span style={{ fontSize: "0.95rem", color: "var(--text-secondary)", fontWeight: 500 }}>
              ({dashboard.activeStudentsCount ?? 0} active)
            </span>
          </div>
        </Card>
        <Card>
          <div style={{ fontSize: "0.76rem", color: "var(--text-secondary)", fontWeight: 600 }}>
            CLASS AVERAGE / MASTERY
          </div>
          <div style={{ fontSize: "1.65rem", fontWeight: 700, color: "var(--primary)", marginTop: 4 }}>
            {dashboard.classAverage}%{" "}
            <span style={{ fontSize: "0.95rem", color: "var(--text-secondary)", fontWeight: 500 }}>
              ({dashboard.classMasteryAverage ?? 0}% mastery)
            </span>
          </div>
        </Card>
        <Card>
          <div style={{ fontSize: "0.76rem", color: "var(--text-secondary)", fontWeight: 600 }}>
            QUIZ PARTICIPATION
          </div>
          <div style={{ fontSize: "1.65rem", fontWeight: 700, color: "var(--text)", marginTop: 4 }}>
            {dashboard.quizParticipationPercent ?? 0}%{" "}
            <span style={{ fontSize: "0.95rem", color: "var(--text-secondary)", fontWeight: 500 }}>
              ({dashboard.totalAttempts} attempts)
            </span>
          </div>
        </Card>
        <Card>
          <div style={{ fontSize: "0.76rem", color: "var(--text-secondary)", fontWeight: 600 }}>
            NEEDING ATTENTION
          </div>
          <div style={{ fontSize: "1.65rem", fontWeight: 700, color: "var(--red)", marginTop: 4 }}>
            {dashboard.lowMasteryStudentsCount ?? dashboard.studentsNeedingAttention.length}
          </div>
        </Card>
      </div>

      <div className="grid-3">
        <Card>
          <h3 style={{ margin: "0 0 10px", fontSize: "0.98rem", color: "var(--text)" }}>
            Score Distribution
          </h3>
          <VerticalBarChart
            items={distBars}
            emptyText="No quiz scores recorded yet."
          />
        </Card>

        <Card>
          <h3 style={{ margin: "0 0 10px", fontSize: "0.98rem", color: "var(--text)" }}>
            Class Score Trend Over Time
          </h3>
          <LineTrendChart
            data={dashboard.classTrendSeries || []}
            valueKey="averageScore"
            labelKey="label"
            detailKey="attemptsCount"
            emptyText="No daily quiz series available yet."
          />
        </Card>

        <Card>
          <h3 style={{ margin: "0 0 10px", fontSize: "0.98rem", color: "var(--text)" }}>
            Student Readiness Split
          </h3>
          <DoughnutChart
            centerValue={`${(dashboard.studentPerformanceTable || []).length}`}
            centerLabel="Students"
            segments={[
              { label: "On Track", value: onTrackCount, color: "#15803D" },
              {
                label: "Needs Attention",
                value: dashboard.studentsNeedingAttention.length,
                color: "#B91C1C",
              },
            ]}
            emptyText="No students enrolled in this course."
          />
        </Card>
      </div>
    </>
  );
}
