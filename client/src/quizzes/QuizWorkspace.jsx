// client/src/quizzes/QuizWorkspace.jsx
// FR-13 to FR-16 & FR-24: Student Adaptive Quizzes + Auto-grading + Flagging;
// Teacher MCQ Generation, Approval Queue & Feedback Review.

import React, { useEffect, useState } from "react";
import {
  ClipboardCheck,
  Sparkles,
  Check,
  X,
  Edit3,
  Flag,
  RotateCcw,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import {
  quizzesApi,
  assessmentApi,
  feedbackApi,
  materialsApi,
} from "../services/platformService";
import { getFriendlyErrorMessage } from "../services/errorMessages";

export default function QuizWorkspace({
  course,
  user,
  initialTopicId = "",
  quizNavigation = null,
  onQuizCompleted,
}) {
  const isTeacherOrAdmin = user.role === "Teacher" || user.role === "Admin";
  const topics = (course.units || []).flatMap((u) =>
    (u.topics || []).map((t) => ({ ...t, unitTitle: u.title }))
  );
  const topicMap = new Map(topics.map((t) => [t.id, t]));

  const [selectedTopicId, setSelectedTopicId] = useState(initialTopicId || topics[0]?.id || "");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Student quiz state
  const [quizQuestions, setQuizQuestions] = useState([]);
  const [quizDifficulty, setQuizDifficulty] = useState("");
  const [adaptiveReason, setAdaptiveReason] = useState("");
  const [quizMeta, setQuizMeta] = useState(null);
  const [answers, setAnswers] = useState({});
  const [retryMissedOnly, setRetryMissedOnly] = useState(false);
  const [quizStartTs, setQuizStartTs] = useState(null);
  const [attemptResult, setAttemptResult] = useState(null);
  const [pastAttempts, setPastAttempts] = useState([]);
  const [historyTopicFilter, setHistoryTopicFilter] = useState("");
  const [historyDifficultyFilter, setHistoryDifficultyFilter] = useState("");
  const [expandedAttemptId, setExpandedAttemptId] = useState(null);
  const [submittingQuiz, setSubmittingQuiz] = useState(false);

  // Teacher bank, materials & feedback state
  const [bankQuestions, setBankQuestions] = useState([]);
  const [courseMaterials, setCourseMaterials] = useState([]);
  const [selectedMaterialId, setSelectedMaterialId] = useState("");
  const [feedbackItems, setFeedbackItems] = useState([]);
  const [genCount, setGenCount] = useState(3);
  const [genDifficulty, setGenDifficulty] = useState("medium");
  const [generating, setGenerating] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editPrompt, setEditPrompt] = useState("");
  const [editOptions, setEditOptions] = useState(["", "", "", ""]);
  const [editCorrectIndex, setEditCorrectIndex] = useState(0);
  const [editExplanation, setEditExplanation] = useState("");

  useEffect(() => {
    if (initialTopicId) {
      setSelectedTopicId(initialTopicId);
    } else if (topics[0]?.id) {
      setSelectedTopicId(topics[0].id);
    }
    if (quizNavigation && quizNavigation.retryMissedOnly !== undefined) {
      setRetryMissedOnly(Boolean(quizNavigation.retryMissedOnly));
    }
    setQuizQuestions([]);
    setQuizMeta(null);
    setAttemptResult(null);
    setError("");
    setNotice("");
    if (isTeacherOrAdmin) {
      loadTeacherData();
    } else {
      loadStudentAttempts();
    }
  }, [course.id, initialTopicId, quizNavigation?.ts]);

  async function loadStudentAttempts(overrides = null) {
    try {
      const filters = overrides || {
        topicId: historyTopicFilter || undefined,
        difficulty: historyDifficultyFilter || undefined,
      };
      const res = await assessmentApi.attempts(course.id, filters);
      setPastAttempts(res.attempts || []);
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "quiz"));
    }
  }

  async function loadTeacherData() {
    try {
      const [qRes, fRes, mRes] = await Promise.all([
        quizzesApi.listQuestions(course.id),
        feedbackApi.list(course.id),
        materialsApi.list(course.id),
      ]);
      setBankQuestions(qRes.questions || []);
      setFeedbackItems(fRes.feedback || []);
      setCourseMaterials(
        (mRes.materials || []).filter(
          (m) => m.active === true && m.approved !== false && m.status === "INDEXED"
        )
      );
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "quiz"));
    }
  }

  async function handleStartQuiz() {
    setError("");
    setNotice("");
    setAttemptResult(null);
    setAnswers({});
    try {
      const res = await quizzesApi.buildQuiz(course.id, {
        topicId: selectedTopicId || null,
        count: 5,
        retryMissedOnly,
      });
      if (!res.questions || res.questions.length === 0) {
        setError("No approved quiz questions available for this selection yet.");
        setQuizQuestions([]);
        return;
      }
      setQuizQuestions(res.questions);
      setQuizDifficulty(res.difficulty);
      setAdaptiveReason(res.adaptiveReason);
      setQuizMeta({
        requestedDifficulty: res.requestedDifficulty || res.difficulty,
        actualDifficulty: res.actualDifficulty || res.difficulty,
        deliveredDifficulties: res.deliveredDifficulties || [res.difficulty],
        fallbackApplied: Boolean(res.fallbackApplied),
        fallbackReason: res.fallbackReason || null,
        adaptiveScore: res.adaptiveScore,
        adaptiveWindowSize: res.adaptiveWindowSize || 0,
      });
      setQuizStartTs(Date.now());
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "quiz"));
    }
  }

  async function handleSubmitQuiz(e) {
    e.preventDefault();
    if (submittingQuiz) return;
    setSubmittingQuiz(true);
    setError("");
    const formatted = quizQuestions.map((q) => ({
      questionId: q.id,
      selectedIndex: answers[q.id] ?? -1,
      ...(Array.isArray(q.optionOrder) ? { optionOrder: q.optionOrder } : {}),
      ...(answers[q.id] !== undefined && q.options[answers[q.id]] !== undefined
        ? { selectedOption: q.options[answers[q.id]] }
        : {}),
    }));
    const timeTakenSec = quizStartTs ? Math.round((Date.now() - quizStartTs) / 1000) : 0;

    try {
      const res = await assessmentApi.submit(course.id, {
        topicId: selectedTopicId || null,
        difficulty: quizDifficulty || "medium",
        answers: formatted,
        timeTakenSec,
        clientAttemptId: `att-ui-${quizStartTs || Date.now()}`,
      });
      setAttemptResult(res.attempt);
      setQuizQuestions([]);
      await loadStudentAttempts();
      if (onQuizCompleted) onQuizCompleted();
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "quiz_submit"));
    } finally {
      setSubmittingQuiz(false);
    }
  }

  async function handleFlagQuestion(questionId, promptText) {
    const reason = window.prompt("Describe the issue with this question:", "Ambiguous or incorrect option");
    if (reason === null) return;
    try {
      await feedbackApi.submit(course.id, {
        targetType: "QUIZ_QUESTION",
        targetId: questionId,
        rating: "flag",
        reason,
        excerpt: promptText.slice(0, 160),
      });
      setNotice("Question flagged for teacher review.");
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "feedback"));
    }
  }

  async function handleGenerateMcqs(e) {
    e.preventDefault();
    if (generating) return;
    setGenerating(true);
    setError("");
    setNotice("");
    try {
      const res = await quizzesApi.generate(course.id, {
        topicId: selectedTopicId,
        materialId: selectedMaterialId || null,
        count: Number(genCount),
        difficulty: genDifficulty,
      });
      setNotice(`Generated ${res.questions.length} MCQs into the teacher review queue.`);
      await loadTeacherData();
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "quiz_generate"));
    } finally {
      setGenerating(false);
    }
  }

  async function handleReviewQuestion(questionId, decision, edits = {}) {
    setError("");
    try {
      await quizzesApi.reviewQuestion(course.id, questionId, { decision, edits });
      setEditingId(null);
      await loadTeacherData();
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "quiz"));
    }
  }

  async function handleReviewFeedback(feedbackId, status, disableTarget = false) {
    setError("");
    const teacherNote = window.prompt("Optional teacher resolution note:", "Reviewed and updated");
    if (teacherNote === null) return;
    try {
      await feedbackApi.review(course.id, feedbackId, {
        status,
        teacherNote,
        disableTarget,
      });
      await loadTeacherData();
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "feedback"));
    }
  }

  if (!isTeacherOrAdmin) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        {error && <div className="alert alert-error">{error}</div>}
        {notice && <div className="alert alert-info">{notice}</div>}

        <div className="card">
          <h3 style={{ margin: "0 0 8px", fontSize: "1.02rem", color: "var(--navy)" }}>
            Adaptive Practice Quiz — {course.code}
          </h3>
          <p style={{ margin: "0 0 14px", fontSize: "0.85rem", color: "var(--text-subtle)" }}>
            Difficulty adapts automatically based on your topic performance. Instant grading & source explanations included.
          </p>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end" }}>
            <div style={{ minWidth: 260, flex: "1 1 260px" }}>
              <label className="label">Topic</label>
              <select
                className="select"
                value={selectedTopicId}
                onChange={(e) => setSelectedTopicId(e.target.value)}
              >
                <option value="">All Course Topics</option>
                {topics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </div>

            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.85rem", paddingBottom: 8 }}>
              <input
                type="checkbox"
                checked={retryMissedOnly}
                onChange={(e) => setRetryMissedOnly(e.target.checked)}
              />
              Retry missed questions only
            </label>

            <button type="button" className="btn btn-primary" onClick={handleStartQuiz}>
              <ClipboardCheck size={15} /> Start Adaptive Quiz
            </button>
          </div>
        </div>

        {quizQuestions.length > 0 && (
          <form className="card" onSubmit={handleSubmitQuiz}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
              <div>
                <span className="badge badge-blue">Difficulty: {quizDifficulty.toUpperCase()}</span>
                {quizMeta && quizMeta.adaptiveWindowSize > 0 && quizMeta.adaptiveScore !== null && (
                  <span className="badge badge-navy" style={{ marginLeft: 6 }}>
                    Rolling Score: {quizMeta.adaptiveScore}% ({quizMeta.adaptiveWindowSize} attempt
                    {quizMeta.adaptiveWindowSize > 1 ? "s" : ""})
                  </span>
                )}
                <span style={{ marginLeft: 10, fontSize: "0.82rem", color: "var(--text-subtle)" }}>
                  {adaptiveReason}
                </span>
              </div>
              <span className="badge badge-navy">{quizQuestions.length} Questions</span>
            </div>
            {quizMeta && quizMeta.fallbackApplied && (
              <div className="alert alert-warning" style={{ marginBottom: 12, fontSize: "0.82rem" }}>
                <strong>Difficulty Fallback Notice:</strong> {quizMeta.fallbackReason}{" "}
                (Requested: {quizMeta.requestedDifficulty}; Delivered:{" "}
                {(quizMeta.deliveredDifficulties || []).join(", ")})
              </div>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {quizQuestions.map((q, idx) => (
                <div key={q.id} className="card-subtle">
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <div style={{ fontWeight: 600, fontSize: "0.94rem" }}>
                      {idx + 1}. {q.prompt}
                    </div>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => handleFlagQuestion(q.id, q.prompt)}
                      title="Flag question"
                    >
                      <Flag size={13} />
                    </button>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
                    {q.options.map((opt, optIdx) => (
                      <label
                        key={optIdx}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          padding: "8px 10px",
                          background: answers[q.id] === optIdx ? "var(--blue-soft)" : "#ffffff",
                          border: "1px solid var(--border)",
                          borderRadius: 7,
                          cursor: "pointer",
                          fontSize: "0.88rem",
                        }}
                      >
                        <input
                          type="radio"
                          name={`q-${q.id}`}
                          checked={answers[q.id] === optIdx}
                          onChange={() => setAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                        />
                        <span>{opt}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div style={{ marginTop: 16 }}>
              <button type="submit" className="btn btn-accent" disabled={submittingQuiz}>
                {submittingQuiz ? "Submitting..." : "Submit & Auto-Grade Quiz"}
              </button>
            </div>
          </form>
        )}

        {attemptResult && (
          <div className="card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
              <h3 style={{ margin: 0, color: "var(--navy)" }}>
                Quiz Result: {attemptResult.scorePercent}% ({attemptResult.correctCount}/{attemptResult.totalQuestions})
              </h3>
              <button type="button" className="btn btn-outline btn-sm" onClick={handleStartQuiz}>
                <RotateCcw size={14} /> Take Next Adaptive Quiz
              </button>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 14 }}>
              {attemptResult.answers.map((ans, idx) => (
                <div
                  key={ans.questionId}
                  className="card-subtle"
                  style={{
                    borderColor: ans.isCorrect ? "#bbf7d0" : "#fecaca",
                    background: ans.isCorrect ? "var(--green-soft)" : "var(--red-soft)",
                  }}
                >
                  <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>
                    {idx + 1}. {ans.prompt}
                  </div>
                  <div style={{ fontSize: "0.84rem", marginTop: 4 }}>
                    <strong>Your Answer:</strong>{" "}
                    {ans.selectedIndex >= 0 ? ans.options[ans.selectedIndex] : "Not answered"}{" "}
                    {ans.isCorrect ? "✓" : `✗ (Correct: ${ans.options[ans.correctIndex]})`}
                  </div>
                  <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginTop: 4 }}>
                    <strong>Explanation:</strong> {ans.explanation}
                    {ans.sourceFile ? ` (${ans.sourceFile}, p. ${ans.sourcePage})` : ""}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
            <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--navy)" }}>
              Recent Quiz History ({pastAttempts.length})
            </h3>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <select
                className="select"
                style={{ width: "auto" }}
                value={historyTopicFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  setHistoryTopicFilter(val);
                  loadStudentAttempts({
                    topicId: val || undefined,
                    difficulty: historyDifficultyFilter || undefined,
                  });
                }}
              >
                <option value="">All Topics</option>
                {topics.map((tp) => (
                  <option key={tp.id} value={tp.id}>
                    {tp.title}
                  </option>
                ))}
              </select>
              <select
                className="select"
                style={{ width: "auto" }}
                value={historyDifficultyFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  setHistoryDifficultyFilter(val);
                  loadStudentAttempts({
                    topicId: historyTopicFilter || undefined,
                    difficulty: val || undefined,
                  });
                }}
              >
                <option value="">All Difficulties</option>
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </div>
          </div>

          {pastAttempts.length === 0 ? (
            <p style={{ fontSize: "0.88rem", color: "var(--text-subtle)", margin: 0 }}>
              No quiz attempts match the selected filter.
            </p>
          ) : (
            <div className="table-responsive">
            <table className="table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Topic</th>
                  <th>Difficulty</th>
                  <th>Score</th>
                  <th>Time</th>
                  <th>Review</th>
                </tr>
              </thead>
              <tbody>
                {pastAttempts.map((a) => {
                  const isExpanded = expandedAttemptId === a.id;
                  return (
                    <React.Fragment key={a.id}>
                      <tr>
                        <td>{new Date(a.submittedAt).toLocaleDateString()}</td>
                        <td>{topicMap.get(a.topicId)?.title || a.topicId || "Mixed"}</td>
                        <td>
                          <span className="badge badge-navy">{a.difficulty}</span>
                        </td>
                        <td>
                          <span
                            className={`badge ${
                              a.scorePercent >= 75
                                ? "badge-green"
                                : a.scorePercent >= 50
                                ? "badge-amber"
                                : "badge-red"
                            }`}
                          >
                            {a.scorePercent}% ({a.correctCount}/{a.totalQuestions})
                          </span>
                        </td>
                        <td>{a.timeTakenSec}s</td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() =>
                              setExpandedAttemptId(isExpanded ? null : a.id)
                            }
                          >
                            {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}{" "}
                            {isExpanded ? "Hide" : "Review"}
                          </button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr>
                          <td colSpan={6} style={{ background: "var(--surface)" }}>
                            <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "6px 0" }}>
                              {(a.answers || []).map((ans, idx) => {
                                const hasCompleteSnapshot =
                                  ans.snapshotStatus !== "legacy_incomplete" &&
                                  Boolean(ans.prompt) &&
                                  Array.isArray(ans.options) &&
                                  ans.options.length > 0;
                                return (
                                  <div
                                    key={ans.questionId || idx}
                                    className="card-subtle"
                                    style={{
                                      borderColor: ans.isCorrect ? "#bbf7d0" : "#fecaca",
                                      background: ans.isCorrect
                                        ? "var(--green-soft)"
                                        : "var(--red-soft)",
                                    }}
                                  >
                                    {hasCompleteSnapshot ? (
                                      <>
                                        <div style={{ fontWeight: 600, fontSize: "0.88rem" }}>
                                          {idx + 1}. {ans.prompt}
                                        </div>
                                        <div style={{ fontSize: "0.82rem", marginTop: 4 }}>
                                          <strong>Your Answer:</strong>{" "}
                                          {ans.selectedIndex >= 0
                                            ? ans.options[ans.selectedIndex]
                                            : "Not answered"}{" "}
                                          {ans.isCorrect
                                            ? "✓"
                                            : `✗ (Correct: ${ans.options[ans.correctIndex]})`}
                                        </div>
                                        {ans.explanation && (
                                          <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 4 }}>
                                            <strong>Explanation:</strong> {ans.explanation}
                                            {ans.sourceFile
                                              ? ` (${ans.sourceFile}, p. ${ans.sourcePage})`
                                              : ""}
                                          </div>
                                        )}
                                      </>
                                    ) : (
                                      <div style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                                        <strong>
                                          Question {idx + 1} (Legacy migrated snapshot):
                                        </strong>{" "}
                                        {ans.isCorrect ? "Correct ✓" : "Incorrect ✗"} — Selected option #
                                        {Number(ans.selectedIndex) + 1}, Correct option #
                                        {Number(ans.correctIndex) + 1} (historical prompt text unavailable).
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Teacher / Admin Quiz Bank & Feedback Review View
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-info">{notice}</div>}

      <form className="card" onSubmit={handleGenerateMcqs}>
        <h3 style={{ margin: "0 0 10px", fontSize: "1rem", color: "var(--navy)", display: "flex", alignItems: "center", gap: 7 }}>
          <Sparkles size={17} color="var(--blue)" /> Generate Grounded MCQs from Course Content
        </h3>
        <div className="grid-4" style={{ alignItems: "end" }}>
          <div>
            <label className="label">Topic</label>
            <select
              className="select"
              value={selectedTopicId}
              onChange={(e) => {
                setSelectedTopicId(e.target.value);
                setSelectedMaterialId("");
              }}
              disabled={generating}
            >
              {topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Approved Material</label>
            <select
              className="select"
              value={selectedMaterialId}
              onChange={(e) => setSelectedMaterialId(e.target.value)}
              disabled={generating}
            >
              <option value="">All Approved Topic Materials</option>
              {courseMaterials
                .filter((m) => !selectedTopicId || m.topicId === selectedTopicId)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fileName} (v{m.version})
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="label">Difficulty & Count</label>
            <div style={{ display: "flex", gap: 6 }}>
              <select
                className="select"
                value={genDifficulty}
                onChange={(e) => setGenDifficulty(e.target.value)}
                disabled={generating}
              >
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
              <input
                type="number"
                min={1}
                max={10}
                className="input"
                style={{ width: 72 }}
                value={genCount}
                onChange={(e) => setGenCount(e.target.value)}
                disabled={generating}
              />
            </div>
          </div>
          <button type="submit" className="btn btn-primary" disabled={generating}>
            <Sparkles size={15} /> {generating ? "Generating..." : "Generate MCQs"}
          </button>
        </div>
      </form>

      <div className="card">
        <h3 style={{ margin: "0 0 12px", fontSize: "1rem", color: "var(--navy)" }}>
          Question Bank & Teacher Approval Queue ({bankQuestions.length})
        </h3>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {bankQuestions.map((q) => (
            <div key={q.id} className="card-subtle">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <span
                    className={`badge ${
                      q.status === "APPROVED"
                        ? "badge-green"
                        : q.status === "REJECTED"
                        ? "badge-red"
                        : "badge-amber"
                    }`}
                  >
                    {q.status}
                  </span>
                  <span className="badge badge-navy">{q.difficulty}</span>
                  <span className="badge badge-blue">
                    {topicMap.get(q.topicId)?.title || q.topicId}
                  </span>
                </div>

                <div style={{ display: "flex", gap: 6 }}>
                  {q.status !== "APPROVED" && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => handleReviewQuestion(q.id, "APPROVE")}
                    >
                      <Check size={13} /> Approve
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => {
                      setEditingId(q.id);
                      setEditPrompt(q.prompt);
                      setEditOptions(Array.isArray(q.options) && q.options.length === 4 ? [...q.options] : ["", "", "", ""]);
                      setEditCorrectIndex(Number.isInteger(q.correctIndex) ? q.correctIndex : 0);
                      setEditExplanation(q.explanation || "");
                    }}
                  >
                    <Edit3 size={13} /> Edit
                  </button>
                  {q.status !== "REJECTED" && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => handleReviewQuestion(q.id, "REJECT")}
                    >
                      <X size={13} /> Reject
                    </button>
                  )}
                </div>
              </div>

              {editingId === q.id ? (
                <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
                  <input
                    className="input"
                    value={editPrompt}
                    onChange={(e) => setEditPrompt(e.target.value)}
                    placeholder="Question prompt"
                  />
                  <div className="grid-2">
                    {editOptions.map((opt, optIdx) => (
                      <div key={optIdx} style={{ display: "flex", gap: 6, alignItems: "center" }}>
                        <input
                          type="radio"
                          name={`edit-correct-${q.id}`}
                          checked={editCorrectIndex === optIdx}
                          onChange={() => setEditCorrectIndex(optIdx)}
                          title="Mark as correct option"
                        />
                        <input
                          className="input"
                          value={opt}
                          onChange={(e) => {
                            const next = [...editOptions];
                            next[optIdx] = e.target.value;
                            setEditOptions(next);
                          }}
                          placeholder={`Option ${optIdx + 1}`}
                        />
                      </div>
                    ))}
                  </div>
                  <input
                    className="input"
                    value={editExplanation}
                    onChange={(e) => setEditExplanation(e.target.value)}
                    placeholder="Explanation"
                  />
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() =>
                        handleReviewQuestion(q.id, "EDIT_AND_APPROVE", {
                          prompt: editPrompt,
                          options: editOptions,
                          correctIndex: editCorrectIndex,
                          explanation: editExplanation,
                        })
                      }
                    >
                      Save & Approve
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => setEditingId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ fontWeight: 600, marginTop: 8, fontSize: "0.92rem" }}>{q.prompt}</div>
              )}

              <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginTop: 6 }}>
                Correct: <strong>{q.options[q.correctIndex]}</strong> • Source: {q.sourceFile} (p. {q.sourcePage})
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h3 style={{ margin: "0 0 12px", fontSize: "1rem", color: "var(--navy)" }}>
          Student Feedback & Flagged Items Review Queue ({feedbackItems.length})
        </h3>
        {feedbackItems.length === 0 ? (
          <p style={{ color: "var(--text-subtle)", fontSize: "0.88rem", margin: 0 }}>
            No feedback flags submitted for this course.
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {feedbackItems.map((fb) => (
              <div key={fb.id} className="card-subtle">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <div style={{ display: "flex", gap: 6 }}>
                    <span className="badge badge-navy">{fb.targetType}</span>
                    <span className={`badge ${fb.status === "PENDING" ? "badge-amber" : "badge-green"}`}>
                      {fb.status}
                    </span>
                  </div>
                  {fb.status === "PENDING" && (
                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => handleReviewFeedback(fb.id, "CORRECTED", fb.targetType === "QUIZ_QUESTION")}
                      >
                        Correct / Disable
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => handleReviewFeedback(fb.id, "RESOLVED", false)}
                      >
                        Resolve
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => handleReviewFeedback(fb.id, "DISMISSED", false)}
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
                <div style={{ fontSize: "0.88rem", marginTop: 6 }}>
                  <strong>Reason:</strong> {fb.reason || fb.rating}
                </div>
                {fb.excerpt && (
                  <div style={{ fontSize: "0.8rem", color: "var(--text-subtle)", marginTop: 4 }}>
                    Excerpt: “{fb.excerpt}”
                  </div>
                )}
                {fb.teacherNote && (
                  <div style={{ fontSize: "0.8rem", color: "var(--green)", marginTop: 4 }}>
                    Teacher note: {fb.teacherNote}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

