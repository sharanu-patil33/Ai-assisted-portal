// client/src/quizzes/QuizWorkspace.jsx
// FR-13 to FR-16 & FR-24: Student Adaptive Quizzes + Auto-grading + Flagging;
// Teacher MCQ Generation, Approval Queue & Feedback Review.
import React, { useEffect, useMemo, useState } from "react";
import { ErrorState } from "../components/ui";
import StudentQuizView from "./StudentQuizView";
import TeacherQuizBankView from "./TeacherQuizBankView";

export default function QuizWorkspace({
  course,
  user,
  initialTopicId = "",
  quizNavigation = null,
  onQuizCompleted,
}) {
  const isTeacherOrAdmin = user.role === "Teacher" || user.role === "Admin";
  const topics = useMemo(
    () =>
      (course.units || []).flatMap((u) =>
        (u.topics || []).map((t) => ({ ...t, unitTitle: u.title }))
      ),
    [course.units]
  );
  const topicMap = useMemo(() => new Map(topics.map((t) => [t.id, t])), [topics]);

  const [selectedTopicId, setSelectedTopicId] = useState(initialTopicId || topics[0]?.id || "");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (initialTopicId) {
      setSelectedTopicId(initialTopicId);
    } else if (topics[0]?.id) {
      setSelectedTopicId(topics[0].id);
    }
    setError("");
    setNotice("");
  }, [course.id, initialTopicId, quizNavigation?.ts]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <ErrorState message={error} onDismiss={() => setError("")} />
      {notice && <div className="alert alert-info">{notice}</div>}

      {isTeacherOrAdmin ? (
        <TeacherQuizBankView
          course={course}
          topics={topics}
          topicMap={topicMap}
          selectedTopicId={selectedTopicId}
          onSelectTopic={setSelectedTopicId}
          onError={setError}
          onNotice={setNotice}
        />
      ) : (
        <StudentQuizView
          course={course}
          topics={topics}
          topicMap={topicMap}
          selectedTopicId={selectedTopicId}
          onSelectTopic={setSelectedTopicId}
          quizNavigation={quizNavigation}
          onQuizCompleted={onQuizCompleted}
          onError={setError}
          onNotice={setNotice}
        />
      )}
    </div>
  );
}
