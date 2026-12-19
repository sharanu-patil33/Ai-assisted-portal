// client/src/pages/CourseWorkspacePage.jsx
import React, { Suspense, lazy, useEffect, useState } from "react";
import {
  LayoutDashboard,
  MessageSquare,
  ClipboardCheck,
  FolderOpen,
  Shield,
} from "lucide-react";
import { LoadingState, PageHeader } from "../components/ui";

const StudentDashboard = lazy(() => import("../dashboards/StudentDashboard"));
const TeacherDashboard = lazy(() => import("../dashboards/TeacherDashboard"));
const AdminPanel = lazy(() => import("../dashboards/AdminPanel"));
const CourseChatbot = lazy(() => import("../chatbot/CourseChatbot"));
const QuizWorkspace = lazy(() => import("../quizzes/QuizWorkspace"));
const CourseMaterialsPanel = lazy(() => import("../components/CourseMaterialsPanel"));

export default function CourseWorkspacePage({
  user,
  course,
  externalNavigationTarget = null,
  onCourseUpdated,
  onNotificationsRefresh,
}) {
  const isTeacherOrAdmin = user.role === "Teacher" || user.role === "Admin";
  const [activeTab, setActiveTab] = useState("dashboard");
  const [quizNavTarget, setQuizNavTarget] = useState(null);
  const [materialNavTarget, setMaterialNavTarget] = useState(null);
  const [assistantNavTarget, setAssistantNavTarget] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  function bumpActivityOnly() {
    setRefreshKey((k) => k + 1);
  }

  function bumpQuizAndNotifications() {
    setRefreshKey((k) => k + 1);
    if (onNotificationsRefresh) onNotificationsRefresh();
  }

  function bumpCourseStructure() {
    setRefreshKey((k) => k + 1);
    if (onCourseUpdated) onCourseUpdated();
  }

  function handleDeepNavigate(target) {
    if (!target || !target.tab) return;
    if (target.tab === "materials") {
      setMaterialNavTarget({
        materialId: target.materialId || null,
        topicId: target.topicId || null,
        ts: Date.now(),
      });
      setActiveTab("materials");
      return;
    }
    if (target.tab === "assistant") {
      setAssistantNavTarget({
        topicId: target.topicId || null,
        suggestedPrompt: target.suggestedPrompt || "",
        ts: Date.now(),
      });
      setActiveTab("assistant");
      return;
    }
    if (target.tab === "quizzes") {
      setQuizNavTarget({
        topicId: target.topicId || "",
        difficulty: target.difficulty || target.recommendedDifficulty || null,
        retryMissedOnly: Boolean(target.retryMissedOnly),
        ts: Date.now(),
      });
      setActiveTab("quizzes");
      return;
    }
    setActiveTab(target.tab);
  }

  useEffect(() => {
    if (
      externalNavigationTarget &&
      (!externalNavigationTarget.courseId || externalNavigationTarget.courseId === course.id)
    ) {
      handleDeepNavigate(externalNavigationTarget);
    }
  }, [externalNavigationTarget, course.id]);

  function handleStartRecommendedQuiz(topicIdOrTarget) {
    if (topicIdOrTarget && typeof topicIdOrTarget === "object") {
      handleDeepNavigate({ tab: "quizzes", ...topicIdOrTarget });
      return;
    }
    handleDeepNavigate({ tab: "quizzes", topicId: topicIdOrTarget || "" });
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="no-print">
        <PageHeader
          title={`${course.code} — ${course.title}`}
          subtitle={course.description || "Explore materials, ask grounded questions, and track mastery."}
        />
      </div>

      <div className="tabs no-print">
        <button
          type="button"
          className={`tab-btn ${activeTab === "dashboard" ? "active" : ""}`}
          onClick={() => setActiveTab("dashboard")}
        >
          <LayoutDashboard size={15} />
          {isTeacherOrAdmin ? "Class Analytics" : "My Progress & Recommendations"}
        </button>

        <button
          type="button"
          className={`tab-btn ${activeTab === "assistant" ? "active" : ""}`}
          onClick={() => setActiveTab("assistant")}
        >
          <MessageSquare size={15} /> AI Course Assistant
        </button>

        <button
          type="button"
          className={`tab-btn ${activeTab === "quizzes" ? "active" : ""}`}
          onClick={() => setActiveTab("quizzes")}
        >
          <ClipboardCheck size={15} />
          {isTeacherOrAdmin ? "Quizzes & Feedback Review" : "Adaptive Quizzes"}
        </button>

        <button
          type="button"
          className={`tab-btn ${activeTab === "materials" ? "active" : ""}`}
          onClick={() => setActiveTab("materials")}
        >
          <FolderOpen size={15} /> Course Materials
        </button>

        {user.role === "Admin" && (
          <button
            type="button"
            className={`tab-btn ${activeTab === "admin" ? "active" : ""}`}
            onClick={() => setActiveTab("admin")}
          >
            <Shield size={15} /> Admin Governance
          </button>
        )}
      </div>

      <Suspense fallback={<LoadingState label="Loading section..." />}>
        {activeTab === "dashboard" &&
          (isTeacherOrAdmin ? (
            <TeacherDashboard
              course={course}
              refreshKey={refreshKey}
              onCourseUpdated={bumpCourseStructure}
            />
          ) : (
            <StudentDashboard
              user={user}
              course={course}
              refreshKey={refreshKey}
              onNavigateTab={setActiveTab}
              onNavigateTarget={handleDeepNavigate}
              onStartRecommendedQuiz={handleStartRecommendedQuiz}
            />
          ))}

        {activeTab === "assistant" && (
          <CourseChatbot
            course={course}
            suggestedPrompt={assistantNavTarget}
            onActivityLogged={bumpActivityOnly}
          />
        )}

        {activeTab === "quizzes" && (
          <QuizWorkspace
            course={course}
            user={user}
            initialTopicId={quizNavTarget?.topicId || ""}
            quizNavigation={quizNavTarget}
            onQuizCompleted={bumpQuizAndNotifications}
          />
        )}

        {activeTab === "materials" && (
          <CourseMaterialsPanel
            course={course}
            user={user}
            highlightedMaterialId={materialNavTarget?.materialId || null}
            highlightedTopicId={materialNavTarget?.topicId || null}
            onCourseDataChanged={bumpActivityOnly}
          />
        )}

        {activeTab === "admin" && user.role === "Admin" && <AdminPanel currentUser={user} />}
      </Suspense>
    </div>
  );
}
