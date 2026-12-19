// client/src/components/CourseManagerPanel.jsx
// FR-03, FR-04: Course Creation with Units/Topics (Teacher/Admin) & Course Enrolment (Student)
import React, { useState } from "react";
import { Plus, BookPlus, UserPlus } from "lucide-react";
import { coursesApi } from "../services/platformService";
import { getFriendlyErrorMessage } from "../services/errorMessages";
import { Badge, Button, Card, EmptyState, ErrorState, FormField, Input } from "./ui";

export default function CourseManagerPanel({ user, courses, onRefreshCourses, onSelectCourse }) {
  const [courseCode, setCourseCode] = useState("");
  const [newCode, setNewCode] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [initialTopic, setInitialTopic] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function handleEnrol(e) {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      const res = await coursesApi.enrol({ courseCode });
      setNotice(
        res.alreadyEnrolled
          ? `Already enrolled in ${res.course.title}.`
          : `Enrolled in ${res.course.title}!`
      );
      setCourseCode("");
      await onRefreshCourses(res.course.id);
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "course"));
    }
  }

  async function handleEnrolCatalog(id) {
    setError("");
    setNotice("");
    try {
      const res = await coursesApi.enrol({ courseId: id });
      setNotice(`Enrolled in ${res.course.title}!`);
      await onRefreshCourses(res.course.id);
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "course"));
    }
  }

  async function handleCreateCourse(e) {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      const res = await coursesApi.create({
        code: newCode,
        title: newTitle,
        description: newDescription,
        units: initialTopic.trim()
          ? [{ title: "Unit 1", topics: [{ title: initialTopic.trim() }] }]
          : [],
      });
      setNotice(`Created course ${res.course.code} — ${res.course.title}.`);
      setNewCode("");
      setNewTitle("");
      setNewDescription("");
      setInitialTopic("");
      await onRefreshCourses(res.course.id);
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "course"));
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <ErrorState message={error} onDismiss={() => setError("")} />
      {notice && <div className="alert alert-info">{notice}</div>}

      {user.role === "Student" && (
        <Card>
          <h3 style={{ margin: "0 0 12px", fontSize: "1.02rem", color: "var(--text)" }}>
            Enrol in a Course
          </h3>
          <form onSubmit={handleEnrol} style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "end", maxWidth: 520 }}>
            <div style={{ flex: "1 1 280px" }}>
              <FormField label="Course code" htmlFor="enrol-course-code" required>
                <Input
                  id="enrol-course-code"
                  placeholder="Enter course code (e.g. CS201, CS302, CS304)"
                  value={courseCode}
                  onChange={(e) => setCourseCode(e.target.value)}
                  required
                />
              </FormField>
            </div>
            <Button type="submit">
              <UserPlus size={15} /> Enrol
            </Button>
          </form>

          {courses.length === 0 ? (
            <div style={{ marginTop: 16 }}>
              <EmptyState title="No courses available in catalog" />
            </div>
          ) : (
            <div className="grid-3" style={{ marginTop: 18 }}>
              {courses.map((c) => (
                <Card subtle key={c.id} style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 10 }}>
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <Badge tone="neutral">{c.code}</Badge>
                      <Badge tone={c.enrolled ? "success" : "warning"}>
                        {c.enrolled ? "Enrolled" : "Available"}
                      </Badge>
                    </div>
                    <div style={{ fontWeight: 700, marginTop: 8, fontSize: "0.95rem" }}>{c.title}</div>
                    <p style={{ fontSize: "0.82rem", color: "var(--text-secondary)", margin: "6px 0 0" }}>
                      {c.description}
                    </p>
                  </div>
                  <div>
                    {c.enrolled ? (
                      <Button variant="outline" size="sm" onClick={() => onSelectCourse(c.id)}>
                        Open Course
                      </Button>
                    ) : (
                      <Button size="sm" onClick={() => handleEnrolCatalog(c.id)}>
                        Enrol Now
                      </Button>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </Card>
      )}

      {(user.role === "Teacher" || user.role === "Admin") && (
        <form className="card" onSubmit={handleCreateCourse}>
          <h3 style={{ margin: "0 0 14px", fontSize: "1.02rem", color: "var(--text)", display: "flex", alignItems: "center", gap: 8 }}>
            <BookPlus size={18} color="var(--primary)" /> Create New Course with Initial Unit & Topic
          </h3>
          <div className="grid-3" style={{ marginBottom: 12 }}>
            <FormField label="Course code" htmlFor="create-course-code" required>
              <Input
                id="create-course-code"
                placeholder="Enter course code (e.g. CS401)"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                required
              />
            </FormField>
            <FormField label="Course name" htmlFor="create-course-title" required>
              <Input
                id="create-course-title"
                placeholder="Enter course name (e.g. Computer Networks)"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                required
              />
            </FormField>
            <FormField label="First topic (Unit 1)" htmlFor="create-course-topic" optional>
              <Input
                id="create-course-topic"
                placeholder="Enter first topic (e.g. OSI & TCP/IP Layers)"
                value={initialTopic}
                onChange={(e) => setInitialTopic(e.target.value)}
              />
            </FormField>
          </div>
          <div style={{ marginBottom: 14 }}>
            <FormField label="Course description" htmlFor="create-course-desc" optional>
              <Input
                id="create-course-desc"
                placeholder="Describe what students will learn"
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
              />
            </FormField>
          </div>
          <Button type="submit">
            <Plus size={15} /> Create Course
          </Button>
        </form>
      )}
    </div>
  );
}
