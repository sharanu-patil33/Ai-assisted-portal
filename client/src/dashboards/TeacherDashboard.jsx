// client/src/dashboards/TeacherDashboard.jsx
// FR-04, FR-22, FR-23: Class average, score distribution, topic performance,
// struggling topic alerts, students needing attention, most-asked doubts, CSV export, and topic creation.
import React, { useEffect, useRef, useState } from "react";
import { analyticsApi, coursesApi } from "../services/platformService";
import { getFriendlyErrorMessage } from "../services/errorMessages";
import { ErrorState, LoadingState } from "../components/ui";
import TeacherAnalyticsChartsSection from "./TeacherAnalyticsChartsSection";
import TeacherPerformanceDetails from "./TeacherPerformanceDetails";

export default function TeacherDashboard({ course, refreshKey, onCourseUpdated }) {
  const [dashboard, setDashboard] = useState(null);
  const [error, setError] = useState("");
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

  async function handleAddTopic(topicPayload) {
    setError("");
    setNotice("");
    try {
      await coursesApi.addTopic(course.id, topicPayload);
      setNotice(`Added topic "${topicPayload.topicTitle}" to ${course.code}.`);
      if (onCourseUpdated) onCourseUpdated();
      return true;
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "course"));
      return false;
    }
  }

  if (error) return <ErrorState message={error} />;
  if (!dashboard) return <LoadingState label="Loading class analytics..." />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {notice && <div className="alert alert-info">{notice}</div>}

      <TeacherAnalyticsChartsSection
        dashboard={dashboard}
        filterTopicId={filterTopicId}
        filterStudentId={filterStudentId}
        filterFromDate={filterFromDate}
        filterToDate={filterToDate}
        onChangeTopicId={setFilterTopicId}
        onChangeStudentId={setFilterStudentId}
        onChangeFromDate={setFilterFromDate}
        onChangeToDate={setFilterToDate}
        onApplyFilters={handleApplyFilters}
        onResetFilters={handleResetFilters}
        onExportCsv={handleExportCsv}
      />

      <TeacherPerformanceDetails
        course={course}
        dashboard={dashboard}
        onAddTopic={handleAddTopic}
      />
    </div>
  );
}
