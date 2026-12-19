// client/src/dashboards/StudentAnalyticsSection.jsx
import React, { useState } from "react";
import { Printer, Filter, Flame, ArrowRight, PlayCircle } from "lucide-react";
import { Badge, Button, Card, ProgressBar } from "../components/ui";
import {
  LineTrendChart,
  VerticalBarChart,
  DoughnutChart,
  ActivitySeriesChart,
} from "../components/AnalyticsCharts";

export default function StudentAnalyticsSection({
  user,
  courseId,
  dashboard,
  overview,
  topRecommendation = null,
  filterTopicId,
  filterFromDate,
  filterToDate,
  onChangeTopicId,
  onChangeFromDate,
  onChangeToDate,
  onApplyFilters,
  onResetFilters,
  onNavigateTarget,
  onStartRecommendedQuiz,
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
        ? "#57232E"
        : d.difficulty === "medium"
        ? "#762F3D"
        : "#15803D",
  }));

  return (
    <>
      <div className="print-only-header">
        <h2 style={{ margin: 0 }}>
          Student Learning Analytics Report — {dashboard.courseCode}: {dashboard.courseTitle}
        </h2>
        <div style={{ fontSize: "0.85rem", color: "#525252", marginTop: 4 }}>
          Generated {new Date().toLocaleString()}
        </div>
      </div>

      <Card
        className="no-print"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 16,
          background: "var(--primary-soft)",
          borderColor: "var(--primary-border)",
        }}
      >
        <div style={{ flex: "1 1 320px" }}>
          <div style={{ fontSize: "0.76rem", fontWeight: 600, color: "var(--primary)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
            {user?.name ? `Welcome back, ${user.name}` : "Continue Learning"}
          </div>
          <h3 style={{ margin: "4px 0 4px", fontSize: "1.08rem", color: "var(--text)" }}>
            {topRecommendation
              ? `Next Step: ${topRecommendation.topicTitle || "Recommended Study"}`
              : "All topics are strong — keep practicing"}
          </h3>
          <p style={{ margin: 0, fontSize: "0.86rem", color: "var(--text-muted)" }}>
            {topRecommendation
              ? topRecommendation.reason || topRecommendation.message
              : `Continue reviewing ${dashboard.courseCode} materials or challenge yourself with an adaptive quiz.`}
          </p>
        </div>

        <div className="row wrap" style={{ gap: 8 }}>
          {topRecommendation?.materialLink && onNavigateTarget && (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                onNavigateTarget({
                  tab: "materials",
                  courseId,
                  topicId: topRecommendation.targetTopicId || topRecommendation.topicId,
                  materialId: topRecommendation.materialLink.materialId,
                })
              }
            >
              Open Material
            </Button>
          )}
          <Button
            onClick={() =>
              onStartRecommendedQuiz &&
              onStartRecommendedQuiz(
                topRecommendation?.practiceQuizLink || { topicId: "" }
              )
            }
          >
            <PlayCircle size={15} />
            {topRecommendation ? "Continue Learning" : "Start Practice Quiz"}
            <ArrowRight size={14} />
          </Button>
        </div>
      </Card>

      {overview && (overview.courses || []).length > 0 && (
        <Card subtle style={{ padding: 14 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 10,
              marginBottom: 8,
            }}
          >
            <strong style={{ fontSize: "0.9rem", color: "var(--text)" }}>
              Enrolled Courses ({overview.totalCoursesEnrolled})
            </strong>
            <div className="row wrap" style={{ gap: 14, fontSize: "0.82rem", color: "var(--text-muted)" }}>
              <span>Overall Completion: <strong>{overview.overallCompletionPercent}%</strong></span>
              <span>Overall Quiz Avg: <strong>{overview.overallAvgQuizScore}%</strong></span>
              <span>Total Attempts: <strong>{overview.totalAttempts}</strong></span>
              <span>Active Days (30d): <strong>{overview.studyConsistency?.activeDaysLast30 || 0}</strong></span>
            </div>
          </div>
          <div className="row wrap" style={{ gap: 8 }}>
            {overview.courses.map((c) => (
              <Badge key={c.courseId} tone={c.courseId === courseId ? "burgundy" : "neutral"}>
                {c.courseCode}: {c.progressPercent}% topics • {c.avgQuizScore}% avg
              </Badge>
            ))}
          </div>
        </Card>
      )}

      <form className="filter-bar no-print" onSubmit={onApplyFilters}>
        <div className="filter-field" style={{ flex: 1 }}>
          <label htmlFor="student-topic-filter">Topic Filter</label>
          <select
            id="student-topic-filter"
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
          <label htmlFor="student-from-date">From Date</label>
          <input
            id="student-from-date"
            type="date"
            className="input"
            value={filterFromDate}
            onChange={(e) => onChangeFromDate(e.target.value)}
          />
        </div>
        <div className="filter-field">
          <label htmlFor="student-to-date">To Date</label>
          <input
            id="student-to-date"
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
        <Button variant="outline" size="sm" onClick={() => window.print()}>
          <Printer size={14} /> Print PDF Report
        </Button>
      </form>

      <div className="grid-4">
        <Card>
          <div style={{ fontSize: "0.76rem", color: "var(--text-secondary)", fontWeight: 600 }}>
            OVERALL PROGRESS
          </div>
          <div style={{ fontSize: "1.65rem", fontWeight: 700, color: "var(--text)", margin: "4px 0 8px" }}>
            {dashboard.overallProgress}%
          </div>
          <ProgressBar value={dashboard.overallProgress} />
          <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: 8 }}>
            {dashboard.completedTopics} done • {dashboard.topicsInProgressCount || 0} active • {notStartedCount} not started
          </div>
        </Card>

        <Card>
          <div style={{ fontSize: "0.76rem", color: "var(--text-secondary)", fontWeight: 600 }}>
            QUIZ PERFORMANCE
          </div>
          <div style={{ fontSize: "1.65rem", fontWeight: 700, color: "var(--primary)", margin: "4px 0 6px" }}>
            {dashboard.avgQuizScore}%
          </div>
          <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)" }}>
            {quizStats.totalCorrect ?? 0}/{quizStats.totalAnswered ?? 0} answers correct ({dashboard.totalAttempts} attempts)
          </div>
        </Card>

        <Card>
          <div style={{ fontSize: "0.76rem", color: "var(--text-secondary)", fontWeight: 600 }}>
            STUDY CONSISTENCY
          </div>
          <div style={{ fontSize: "1.65rem", fontWeight: 700, color: "var(--text)", margin: "4px 0 6px", display: "flex", alignItems: "center", gap: 6 }}>
            <Flame size={20} color="#B45309" /> {consistency.currentStreakDays || 0}d streak
          </div>
          <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)" }}>
            {consistency.activeDaysLast7 || 0}/7d active • {consistency.activeDaysLast30 || 0}/30d active
          </div>
        </Card>

        <Card>
          <div style={{ fontSize: "0.76rem", color: "var(--text-secondary)", fontWeight: 600 }}>
            MATERIAL COVERAGE & RISK
          </div>
          <div style={{ fontSize: "1.65rem", fontWeight: 700, color: "var(--green)", margin: "4px 0 6px" }}>
            {matCoverage.readCount || 0}/{matCoverage.totalMaterials || 0}
          </div>
          <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)" }}>
            Materials studied ({matCoverage.coveragePercent || 0}%) • Weak topics: <strong>{dashboard.weakAreas.length}</strong>
          </div>
        </Card>
      </div>

      <div className="grid-2">
        <Card>
          <h3 style={{ margin: "0 0 10px", fontSize: "0.98rem", color: "var(--text)" }}>
            Quiz Score Trajectory
          </h3>
          <LineTrendChart
            data={lineTrendData}
            valueKey="scorePercent"
            labelKey="label"
            detailKey="detail"
            emptyText="Complete a quiz in this course to plot your score trend."
          />
        </Card>

        <Card>
          <h3 style={{ margin: "0 0 10px", fontSize: "0.98rem", color: "var(--text)" }}>
            Topic Mastery Distribution
          </h3>
          <DoughnutChart
            centerValue={`${dashboard.totalTopics}`}
            centerLabel="Topics"
            segments={[
              { label: "Strong (>=75%)", value: dashboard.strongAreas.length, color: "#15803D" },
              { label: "Moderate (50-74%)", value: moderateCount, color: "#B45309" },
              { label: "Weak (<50%)", value: dashboard.weakAreas.length, color: "#B91C1C" },
              { label: "Not Started", value: notStartedCount, color: "#A3A3A3" },
            ]}
            emptyText="No topics defined in this course filter."
          />
        </Card>
      </div>

      <div className="grid-2">
        <Card>
          <h3 style={{ margin: "0 0 10px", fontSize: "0.98rem", color: "var(--text)" }}>
            Accuracy by Quiz Difficulty
          </h3>
          <VerticalBarChart
            items={difficultyBars}
            maxVal={100}
            suffix="%"
            emptyText="No graded quiz attempts match the current filter."
          />
        </Card>

        <Card>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
            <h3 style={{ margin: 0, fontSize: "0.98rem", color: "var(--text)" }}>
              Activity Frequency
            </h3>
            <div className="row" style={{ gap: 6 }}>
              <Button
                variant={activityWindowMode === "daily14d" ? "primary" : "outline"}
                size="sm"
                className="no-print"
                onClick={() => setActivityWindowMode("daily14d")}
              >
                14 Days
              </Button>
              <Button
                variant={activityWindowMode === "weekly4w" ? "primary" : "outline"}
                size="sm"
                className="no-print"
                onClick={() => setActivityWindowMode("weekly4w")}
              >
                4 Weeks
              </Button>
            </div>
          </div>
          <ActivitySeriesChart
            series={
              activityWindowMode === "weekly4w"
                ? dashboard.activityTrends?.weekly4w || []
                : dashboard.activityTrends?.daily14d || []
            }
          />
        </Card>
      </div>
    </>
  );
}
