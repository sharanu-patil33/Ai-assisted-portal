import React from "react";
import { BookOpen, PlusCircle, Compass, ShieldCheck } from "lucide-react";
import { Badge, Button } from "./ui";

export default function Sidebar({
  user,
  courses = [],
  selectedCourseId = "",
  showManageCourses = false,
  onSelectCourse,
  onToggleManageCourses,
  isOpen = false,
  onCloseMobile,
}) {
  const isStudent = user.role === "Student";

  return (
    <aside className={`sidebar no-print ${isOpen ? "sidebar-open" : ""}`} aria-label="Workspace navigation">
      <div>
        <div className="sidebar-section-label">
          {isStudent ? "Enrolled Courses" : "Course Workspace"}
        </div>
        {courses.length === 0 ? (
          <p style={{ fontSize: "0.82rem", color: "var(--text-secondary)", margin: 0 }}>
            {isStudent ? "Not enrolled in any course yet." : "No courses available yet."}
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {courses.map((c) => {
              const isSelected = !showManageCourses && c.id === selectedCourseId;
              return (
                <button
                  key={c.id}
                  type="button"
                  className={`sidebar-item ${isSelected ? "active" : ""}`}
                  onClick={() => {
                    onSelectCourse(c.id);
                    if (onCloseMobile) onCloseMobile();
                  }}
                >
                  <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                    <BookOpen size={14} style={{ flexShrink: 0 }} />
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {c.code} — {c.title}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div style={{ borderTop: "1px solid var(--border)", paddingTop: 14, display: "flex", flexDirection: "column", gap: 8 }}>
        <div className="sidebar-section-label">Workspace Actions</div>
        <Button
          variant={showManageCourses ? "primary" : "outline"}
          size="sm"
          style={{ width: "100%", justifyContent: "flex-start" }}
          onClick={() => {
            onToggleManageCourses();
            if (onCloseMobile) onCloseMobile();
          }}
        >
          {isStudent ? <Compass size={14} /> : <PlusCircle size={14} />}
          {showManageCourses
            ? "Back to Course Workspace"
            : isStudent
            ? "Enrol / Course Catalog"
            : user.role === "Admin"
            ? "Courses & Governance"
            : "Create Course"}
        </Button>

        {user.role === "Admin" && (
          <div className="card-subtle" style={{ padding: 10, fontSize: "0.78rem", color: "var(--text-muted)" }}>
            <div className="row" style={{ gap: 6, fontWeight: 600, color: "var(--text)" }}>
              <ShieldCheck size={14} color="var(--primary)" /> Administrator Mode
            </div>
            <div style={{ marginTop: 4 }}>
              Manage users, roles, courses, and audit logs from Governance.
            </div>
          </div>
        )}
      </div>

      <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12, fontSize: "0.78rem", color: "var(--text-secondary)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span>Signed in role</span>
          <Badge tone="neutral">{user.role}</Badge>
        </div>
      </div>
    </aside>
  );
}
