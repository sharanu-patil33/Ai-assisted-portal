// client/src/App.jsx
import React, { Suspense, lazy, useEffect, useState } from "react";
import { getStoredToken, setStoredToken } from "./services/apiClient";
import { authApi, coursesApi, notificationsApi } from "./services/platformService";
import { getFriendlyErrorMessage } from "./services/errorMessages";
import Layout from "./components/Layout";
import LoginPage from "./pages/LoginPage";
import { ErrorState, LoadingState } from "./components/ui";

const RegisterPage = lazy(() => import("./pages/RegisterPage"));
const LandingPage = lazy(() => import("./pages/LandingPage"));
const CourseManagerPanel = lazy(() => import("./components/CourseManagerPanel"));
const CourseWorkspacePage = lazy(() => import("./pages/CourseWorkspacePage"));
const AdminPanel = lazy(() => import("./dashboards/AdminPanel"));

export default function App() {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [publicView, setPublicView] = useState("login");
  const [courses, setCourses] = useState([]);
  const [selectedCourseId, setSelectedCourseId] = useState("");
  const [notifications, setNotifications] = useState([]);
  const [showManageCourses, setShowManageCourses] = useState(false);
  const [pendingNavigationTarget, setPendingNavigationTarget] = useState(null);
  const [appError, setAppError] = useState("");

  async function loadWorkspaceData(preferredCourseId = null) {
    try {
      setAppError("");
      const [cRes, nRes] = await Promise.all([
        coursesApi.list(),
        notificationsApi.list(),
      ]);
      const list = cRes.courses || [];
      setCourses(list);
      setNotifications(nRes.notifications || []);

      const accessible = list.filter((c) => c.enrolled || c.isOwner);
      const pool = accessible.length > 0 ? accessible : list;
      const targetId =
        preferredCourseId && pool.some((c) => c.id === preferredCourseId)
          ? preferredCourseId
          : selectedCourseId && pool.some((c) => c.id === selectedCourseId)
          ? selectedCourseId
          : pool[0]?.id || "";
      setSelectedCourseId(targetId);
    } catch (err) {
      setAppError(getFriendlyErrorMessage(err, "course"));
    }
  }

  useEffect(() => {
    async function restoreSession() {
      const token = getStoredToken();
      if (!token) {
        setBooting(false);
        return;
      }
      try {
        const res = await authApi.me();
        setUser(res.user);
        await loadWorkspaceData();
      } catch (_err) {
        setStoredToken(null);
      } finally {
        setBooting(false);
      }
    }
    restoreSession();
  }, []);

  async function refreshNotificationsOnly() {
    try {
      const nRes = await notificationsApi.list();
      setNotifications(nRes.notifications || []);
    } catch (_err) {
      // Non-blocking notification refresh
    }
  }

  async function handleAuthenticated(loggedInUser, token) {
    setStoredToken(token);
    setUser(loggedInUser);
    await loadWorkspaceData();
  }

  async function handleLogout() {
    try {
      await authApi.logout();
    } catch (_err) {
      // Clear local session cleanly even if token was already expired/revoked
    }
    setStoredToken(null);
    setUser(null);
    setCourses([]);
    setSelectedCourseId("");
    setNotifications([]);
    setPublicView("login");
  }

  async function handleMarkNotificationRead(id) {
    try {
      await notificationsApi.markRead(id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, read: true } : n))
      );
    } catch (err) {
      setAppError(getFriendlyErrorMessage(err, "notifications"));
    }
  }

  async function handleMarkAllNotificationsRead() {
    try {
      await notificationsApi.markAllRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    } catch (err) {
      setAppError(getFriendlyErrorMessage(err, "notifications"));
    }
  }

  async function handleNotificationAction(notif) {
    if (!notif || !notif.actionTarget) return;
    const target = notif.actionTarget;
    if (target.courseId) {
      setSelectedCourseId(target.courseId);
      setShowManageCourses(false);
    }
    setPendingNavigationTarget({ ...target, ts: Date.now() });
    if (!notif.read && notif.id) {
      try {
        await handleMarkNotificationRead(notif.id);
      } catch (_err) {
        // Non-blocking read sync
      }
    }
  }

  if (booting) {
    return (
      <div style={{ maxWidth: 460, margin: "64px auto", padding: "0 16px" }}>
        <LoadingState label="Loading AI-Assisted Personalized Learning System..." />
      </div>
    );
  }

  if (!user) {
    if (publicView === "register") {
      return (
        <Suspense fallback={<LoadingState label="Loading registration..." />}>
          <RegisterPage
            onAuthenticated={handleAuthenticated}
            onNavigateView={setPublicView}
          />
        </Suspense>
      );
    }
    if (publicView === "landing") {
      return (
        <Suspense fallback={<LoadingState label="Loading platform overview..." />}>
          <LandingPage onNavigateView={setPublicView} />
        </Suspense>
      );
    }
    return (
      <LoginPage
        onAuthenticated={handleAuthenticated}
        onNavigateView={setPublicView}
      />
    );
  }

  const accessibleCourses =
    user.role === "Student" ? courses.filter((c) => c.enrolled) : courses;
  const activeCourse =
    accessibleCourses.find((c) => c.id === selectedCourseId) || accessibleCourses[0] || null;

  return (
    <Layout
      user={user}
      courses={accessibleCourses}
      selectedCourseId={activeCourse?.id || ""}
      showManageCourses={showManageCourses || !activeCourse}
      onSelectCourse={(id) => {
        setSelectedCourseId(id);
        setShowManageCourses(false);
      }}
      onToggleManageCourses={() => setShowManageCourses((v) => !v)}
      notifications={notifications}
      onMarkNotificationRead={handleMarkNotificationRead}
      onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
      onNotificationAction={handleNotificationAction}
      onLogout={handleLogout}
    >
      <ErrorState message={appError} onDismiss={() => setAppError("")} />

      <Suspense fallback={<LoadingState label="Loading workspace module..." />}>
        {showManageCourses || !activeCourse ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <CourseManagerPanel
              user={user}
              courses={courses}
              onRefreshCourses={(id) => loadWorkspaceData(id)}
              onSelectCourse={(id) => {
                setSelectedCourseId(id);
                setShowManageCourses(false);
              }}
            />
            {user.role === "Admin" && <AdminPanel currentUser={user} />}
          </div>
        ) : (
          <CourseWorkspacePage
            user={user}
            course={activeCourse}
            externalNavigationTarget={pendingNavigationTarget}
            onCourseUpdated={() => loadWorkspaceData(activeCourse.id)}
            onNotificationsRefresh={refreshNotificationsOnly}
          />
        )}
      </Suspense>
    </Layout>
  );
}
