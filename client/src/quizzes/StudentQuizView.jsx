// client/src/quizzes/StudentQuizView.jsx
import React, { useEffect, useState } from "react";
import {
  ClipboardCheck,
  Flag,
  RotateCcw,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { quizzesApi, assessmentApi, feedbackApi } from "../services/platformService";
import { getFriendlyErrorMessage } from "../services/errorMessages";
import AttemptAnswerReviewList from "./AttemptAnswerReviewList";

export default function StudentQuizView({
  course,
  topics,
  topicMap,
  selectedTopicId,
  onSelectTopic,
  quizNavigation,
  onQuizCompleted,
  onError,
  onNotice,
}) {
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
  const [flaggingQuestionId, setFlaggingQuestionId] = useState(null);
  const [flagReason, setFlagReason] = useState("Ambiguous or incorrect option");
  const [submittingFlag, setSubmittingFlag] = useState(false);

  async function loadStudentAttempts(overrides = null) {
    try {
      const filters = overrides || {
        topicId: historyTopicFilter || undefined,
        difficulty: historyDifficultyFilter || undefined,
      };
      const res = await assessmentApi.attempts(course.id, filters);
      setPastAttempts(res.attempts || []);
    } catch (err) {
      onError(getFriendlyErrorMessage(err, "quiz"));
    }
  }

  useEffect(() => {
    if (quizNavigation && quizNavigation.retryMissedOnly !== undefined) {
      setRetryMissedOnly(Boolean(quizNavigation.retryMissedOnly));
    }
    setQuizQuestions([]);
    setQuizMeta(null);
    setAttemptResult(null);
    loadStudentAttempts();
  }, [course.id, quizNavigation?.ts]);

  async function handleStartQuiz() {
    onError("");
    onNotice("");
    setAttemptResult(null);
    setAnswers({});
    try {
      const res = await quizzesApi.buildQuiz(course.id, {
        topicId: selectedTopicId || null,
        count: 5,
        retryMissedOnly,
      });
      if (!res.questions || res.questions.length === 0) {
        onError("No approved quiz questions available for this selection yet.");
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
      onError(getFriendlyErrorMessage(err, "quiz"));
    }
  }

  async function handleSubmitQuiz(e) {
    e.preventDefault();
    if (submittingQuiz) return;
    setSubmittingQuiz(true);
    onError("");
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
      onError(getFriendlyErrorMessage(err, "quiz_submit"));
    } finally {
      setSubmittingQuiz(false);
    }
  }

  function openFlagDialog(questionId) {
    setFlaggingQuestionId((prev) => (prev === questionId ? null : questionId));
    setFlagReason("Ambiguous or incorrect option");
  }

  async function handleFlagQuestion(questionId, promptText) {
    if (submittingFlag) return;
    setSubmittingFlag(true);
    onError("");
    try {
      await feedbackApi.submit(course.id, {
        targetType: "QUIZ_QUESTION",
        targetId: questionId,
        rating: "flag",
        reason: flagReason.trim() || "Ambiguous or incorrect option",
        excerpt: promptText.slice(0, 160),
      });
      setFlaggingQuestionId(null);
      setFlagReason("Ambiguous or incorrect option");
      onNotice("Question flagged for teacher review.");
    } catch (err) {
      onError(getFriendlyErrorMessage(err, "feedback"));
    } finally {
      setSubmittingFlag(false);
    }
  }

  return (
    <>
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
              onChange={(e) => onSelectTopic(e.target.value)}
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
                  Adaptive Window Avg: {quizMeta.adaptiveScore}% ({quizMeta.adaptiveWindowSize} attempt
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
                    onClick={() => openFlagDialog(q.id)}
                    title="Flag question"
                  >
                    <Flag size={13} />
                  </button>
                </div>

                {flaggingQuestionId === q.id && (
                  <div
                    style={{
                      marginTop: 10,
                      padding: 10,
                      borderRadius: 8,
                      border: "1px solid var(--border)",
                      background: "#ffffff",
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                    }}
                  >
                    <label className="label" style={{ margin: 0, fontSize: "0.8rem" }}>
                      Describe the issue with this question
                    </label>
                    <input
                      className="input"
                      value={flagReason}
                      onChange={(e) => setFlagReason(e.target.value)}
                      placeholder="Ambiguous or incorrect option"
                    />
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={submittingFlag}
                        onClick={() => handleFlagQuestion(q.id, q.prompt)}
                      >
                        {submittingFlag ? "Submitting..." : "Submit Flag"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={submittingFlag}
                        onClick={() => setFlaggingQuestionId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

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

          <div style={{ marginTop: 14 }}>
            <AttemptAnswerReviewList answers={attemptResult.answers || []} />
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
                            onClick={() => setExpandedAttemptId(isExpanded ? null : a.id)}
                          >
                            {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}{" "}
                            {isExpanded ? "Hide" : "Review"}
                          </button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr>
                          <td colSpan={6} style={{ background: "var(--surface)" }}>
                            <div style={{ padding: "6px 0" }}>
                              <AttemptAnswerReviewList answers={a.answers || []} />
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
    </>
  );
}
