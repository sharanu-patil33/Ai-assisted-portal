// client/src/dashboards/StudentDashboard.jsx
// FR-18 to FR-21: Welcome & Continue Learning, Topic Mastery, Quiz Analytics & Recommendations
import React, { useEffect, useRef, useState } from "react";
import { analyticsApi, recommendationsApi } from "../services/platformService";
import { getFriendlyErrorMessage } from "../services/errorMessages";
import { ErrorState, LoadingState } from "../components/ui";
import StudentAnalyticsSection from "./StudentAnalyticsSection";
import StudentMasteryAndRecommendations from "./StudentMasteryAndRecommendations";

export default function StudentDashboard({
  user,
  course,
  refreshKey,
  onNavigateTab,
  onNavigateTarget,
  onStartRecommendedQuiz,
}) {
  const [dashboard, setDashboard] = useState(null);
  const [overview, setOverview] = useState(null);
  const [recommendations, setRecommendations] = useState([]);
  const [activities, setActivities] = useState([]);
  const [filterTopicId, setFilterTopicId] = useState("");
  const [filterFromDate, setFilterFromDate] = useState("");
  const [filterToDate, setFilterToDate] = useState("");
  const [appliedFilters, setAppliedFilters] = useState({});
  const lastCourseIdRef = useRef(course.id);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const switchedCourse = lastCourseIdRef.current !== course.id;
    let effectiveFilters = appliedFilters;
    if (switchedCourse) {
      lastCourseIdRef.current = course.id;
      setFilterTopicId("");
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
      setLoading(true);
      try {
        const [dRes, rRes, aRes, oRes] = await Promise.all([
          analyticsApi.studentDashboard(course.id, effectiveFilters),
          recommendationsApi.list(course.id),
          analyticsApi.activities(course.id, { limit: 15, ...effectiveFilters }),
          analyticsApi.studentOverview().catch(() => ({ overview: null })),
        ]);
        if (!active) return;
        setDashboard(dRes.dashboard);
        setOverview(oRes && oRes.overview ? oRes.overview : null);
        setRecommendations(rRes.recommendations || []);
        setActivities(aRes.activities || []);
      } catch (err) {
        if (active) setError(getFriendlyErrorMessage(err, "analytics"));
      } finally {
        if (active) setLoading(false);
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
      ...(filterFromDate ? { fromDate: filterFromDate } : {}),
      ...(filterToDate ? { toDate: filterToDate } : {}),
    });
  }

  function handleResetFilters() {
    setFilterTopicId("");
    setFilterFromDate("");
    setFilterToDate("");
    setAppliedFilters({});
  }

  if (error) return <ErrorState message={error} />;
  if (loading || !dashboard) return <LoadingState label="Loading your learning progress..." />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <StudentAnalyticsSection
        user={user}
        courseId={course.id}
        dashboard={dashboard}
        overview={overview}
        topRecommendation={recommendations[0] || null}
        filterTopicId={filterTopicId}
        filterFromDate={filterFromDate}
        filterToDate={filterToDate}
        onChangeTopicId={setFilterTopicId}
        onChangeFromDate={setFilterFromDate}
        onChangeToDate={setFilterToDate}
        onApplyFilters={handleApplyFilters}
        onResetFilters={handleResetFilters}
        onNavigateTarget={onNavigateTarget}
        onStartRecommendedQuiz={onStartRecommendedQuiz}
      />
      <StudentMasteryAndRecommendations
        courseId={course.id}
        dashboard={dashboard}
        recommendations={recommendations}
        activities={activities}
        onNavigateTab={onNavigateTab}
        onNavigateTarget={onNavigateTarget}
        onStartRecommendedQuiz={onStartRecommendedQuiz}
      />
    </div>
  );
}
