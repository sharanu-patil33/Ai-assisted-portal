// client/src/components/Layout.jsx
import React, { useState } from "react";
import Header from "./Header";
import Sidebar from "./Sidebar";

export default function Layout({
  user,
  courses = [],
  selectedCourseId = "",
  showManageCourses = false,
  onSelectCourse,
  onToggleManageCourses,
  notifications = [],
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onNotificationAction,
  onLogout,
  children,
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="app-shell">
      <Header
        user={user}
        notifications={notifications}
        onMarkNotificationRead={onMarkNotificationRead}
        onMarkAllNotificationsRead={onMarkAllNotificationsRead}
        onNotificationAction={onNotificationAction}
        onLogout={onLogout}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
      />

      <div className="shell-body">
        <Sidebar
          user={user}
          courses={courses}
          selectedCourseId={selectedCourseId}
          showManageCourses={showManageCourses}
          onSelectCourse={onSelectCourse}
          onToggleManageCourses={onToggleManageCourses}
          isOpen={sidebarOpen}
          onCloseMobile={() => setSidebarOpen(false)}
        />
        <main className="main-content">{children}</main>
      </div>
    </div>
  );
}
