// client/src/quizzes/StudentQuizView.jsx
import React, { useEffect, useState } from "react";
import {
  ClipboardCheck,
  Flag,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Clock,
} from "lucide-react";
import { quizzesApi, assessmentApi, feedbackApi } from "../services/platformService";
import { getFriendlyErrorMessage } from "../services/errorMessages";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FormField,
  Input,
  ProgressBar,
  Select,
} from "../components/ui";
import AttemptAnswerReviewList from "./AttemptAnswerReviewList";

function formatElapsed(seconds = 0) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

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
  const [activeQuestionIdx, setActiveQuestionIdx] = useState(0);
  const [quizDifficulty, setQuizDifficulty] = useState("");
  const [adaptiveReason, setAdaptiveReason] = useState("");
  const [quizMeta, setQuizMeta] = useState(null);
  const [answers, setAnswers] = useState({});
  const [retryMissedOnly, setRetryMissedOnly] = useState(false);
  const [quizStartTs, setQuizStartTs] = useState(null);
  const [elapsedSec, setElapsedSec] = useState(0);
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
    setActiveQuestionIdx(0);
    setQuizMeta(null);
    setAttemptResult(null);
    setQuizStartTs(null);
    setElapsedSec(0);
    loadStudentAttempts();
  }, [course.id, quizNavigation?.ts]);

  useEffect(() => {
    if (quizQuestions.length === 0 || !quizStartTs) return undefined;
    const timer = setInterval(() => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - quizStartTs) / 1000)));
    }, 1000);
    return () => clearInterval(timer);
  }, [quizQuestions.length, quizStartTs]);

  async function handleStartQuiz() {
    onError("");
    onNotice("");
    setAttemptResult(null);
    setAnswers({});
    setActiveQuestionIdx(0);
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
      const now = Date.now();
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
      setQuizStartTs(now);
      setElapsedSec(0);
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
      setQuizStartTs(null);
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

  function jumpToQuestion(idx) {
    setActiveQuestionIdx(idx);
    const el = document.getElementById(`quiz-question-${idx}`);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  const answeredCount = quizQuestions.filter((q) => answers[q.id] !== undefined).length;
  const quizProgressPercent =
    quizQuestions.length > 0 ? Math.round((answeredCount / quizQuestions.length) * 100) : 0;

  return (
    <>
      <Card>
        <h3 style={{ margin: "0 0 6px", fontSize: "1.04rem", color: "var(--text)" }}>
          Adaptive Practice Quiz — {course.code}
        </h3>
        <p style={{ margin: "0 0 14px", fontSize: "0.86rem", color: "var(--text-secondary)" }}>
          Select a topic to begin. Difficulty adjusts based on your recent performance, with instant grading and grounded explanations.
        </p>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end" }}>
          <div style={{ minWidth: 260, flex: "1 1 260px" }}>
            <FormField label="Practice topic" htmlFor="student-quiz-topic">
              <Select
                id="student-quiz-topic"
                value={selectedTopicId}
                onChange={(e) => onSelectTopic(e.target.value)}
              >
                <option value="">All Course Topics</option>
                {topics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.85rem", paddingBottom: 9, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={retryMissedOnly}
              onChange={(e) => setRetryMissedOnly(e.target.checked)}
            />
            Retry missed questions only
          </label>

          <Button onClick={handleStartQuiz}>
            <ClipboardCheck size={15} /> Start Adaptive Quiz
          </Button>
        </div>
      </Card>

      {quizQuestions.length > 0 && (
        <form className="card" onSubmit={handleSubmitQuiz}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
            <div className="row wrap" style={{ gap: 8 }}>
              <Badge tone="burgundy">Difficulty: {quizDifficulty.toUpperCase()}</Badge>
              {quizMeta && quizMeta.adaptiveWindowSize > 0 && quizMeta.adaptiveScore !== null && (
                <Badge tone="neutral">
                  Adaptive Window Avg: {quizMeta.adaptiveScore}% ({quizMeta.adaptiveWindowSize} attempt
                  {quizMeta.adaptiveWindowSize > 1 ? "s" : ""})
                </Badge>
              )}
              <span style={{ fontSize: "0.82rem", color: "var(--text-secondary)" }}>
                {adaptiveReason}
              </span>
            </div>

            <div className="row" style={{ gap: 8 }}>
              <Badge tone="neutral">
                <Clock size={12} /> {formatElapsed(elapsedSec)}
              </Badge>
              <Badge tone="neutral">
                Question {activeQuestionIdx + 1} of {quizQuestions.length}
              </Badge>
            </div>
          </div>

          <div style={{ marginBottom: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.78rem", color: "var(--text-secondary)", marginBottom: 5 }}>
              <span>{answeredCount} of {quizQuestions.length} answered</span>
              <span>{quizProgressPercent}% complete</span>
            </div>
            <ProgressBar value={quizProgressPercent} />
          </div>

          <div className="row wrap" style={{ gap: 6, marginBottom: 14 }}>
            {quizQuestions.map((q, idx) => {
              const isCurrent = idx === activeQuestionIdx;
              const isAnswered = answers[q.id] !== undefined;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => jumpToQuestion(idx)}
                  className={`btn btn-sm ${isCurrent ? "btn-primary" : isAnswered ? "btn-outline" : "btn-ghost"}`}
                  style={{
                    minWidth: 34,
                    borderColor: isAnswered && !isCurrent ? "var(--primary-border)" : undefined,
                  }}
                >
                  Q{idx + 1}
                </button>
              );
            })}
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
              <Card
                subtle
                key={q.id}
                id={`quiz-question-${idx}`}
                style={{
                  borderColor: idx === activeQuestionIdx ? "var(--primary)" : "var(--border)",
                  background: "var(--surface)",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <div style={{ fontWeight: 600, fontSize: "0.95rem" }}>
                    {idx + 1}. {q.prompt}
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => openFlagDialog(q.id)}
                    title="Flag question"
                  >
                    <Flag size={13} />
                  </Button>
                </div>

                {flaggingQuestionId === q.id && (
                  <div
                    style={{
                      marginTop: 10,
                      padding: 10,
                      borderRadius: "var(--radius-md)",
                      border: "1px solid var(--border)",
                      background: "var(--bg-page)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                    }}
                  >
                    <label className="label" style={{ margin: 0, fontSize: "0.8rem" }}>
                      Describe the issue with this question
                    </label>
                    <Input
                      value={flagReason}
                      onChange={(e) => setFlagReason(e.target.value)}
                      placeholder="Explain why this question or option looks unclear"
                    />
                    <div className="row" style={{ gap: 8 }}>
                      <Button
                        size="sm"
                        disabled={submittingFlag}
                        onClick={() => handleFlagQuestion(q.id, q.prompt)}
                      >
                        {submittingFlag ? "Submitting..." : "Submit Flag"}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={submittingFlag}
                        onClick={() => setFlaggingQuestionId(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}

                <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
                  {q.options.map((opt, optIdx) => (
                    <label
                      key={optIdx}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        padding: "9px 12px",
                        background: answers[q.id] === optIdx ? "var(--primary-soft)" : "var(--surface)",
                        border: `1px solid ${answers[q.id] === optIdx ? "var(--primary-border)" : "var(--border)"}`,
                        borderRadius: "var(--radius-md)",
                        cursor: "pointer",
                        fontSize: "0.89rem",
                      }}
                    >
                      <input
                        type="radio"
                        name={`q-${q.id}`}
                        checked={answers[q.id] === optIdx}
                        onChange={() => {
                          setAnswers((prev) => ({ ...prev, [q.id]: optIdx }));
                          setActiveQuestionIdx(idx);
                        }}
                      />
                      <span>{opt}</span>
                    </label>
                  ))}
                </div>
              </Card>
            ))}
          </div>

          <div style={{ marginTop: 16, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
            <div className="row" style={{ gap: 8 }}>
              <Button
                variant="outline"
                size="sm"
                disabled={activeQuestionIdx === 0}
                onClick={() => jumpToQuestion(Math.max(0, activeQuestionIdx - 1))}
              >
                <ChevronLeft size={14} /> Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={activeQuestionIdx >= quizQuestions.length - 1}
                onClick={() => jumpToQuestion(Math.min(quizQuestions.length - 1, activeQuestionIdx + 1))}
              >
                Next <ChevronRight size={14} />
              </Button>
            </div>

            <Button type="submit" disabled={submittingQuiz}>
              {submittingQuiz ? "Submitting..." : "Submit & Auto-Grade Quiz"}
            </Button>
          </div>
        </form>
      )}

      {attemptResult && (
        <Card>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
            <h3 style={{ margin: 0, color: "var(--text)" }}>
              Quiz Result: {attemptResult.scorePercent}% ({attemptResult.correctCount}/{attemptResult.totalQuestions})
            </h3>
            <Button variant="outline" size="sm" onClick={handleStartQuiz}>
              <RotateCcw size={14} /> Take Next Adaptive Quiz
            </Button>
          </div>

          <div style={{ marginTop: 14 }}>
            <AttemptAnswerReviewList answers={attemptResult.answers || []} />
          </div>
        </Card>
      )}

      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: "1rem", color: "var(--text)" }}>
            Recent Quiz History ({pastAttempts.length})
          </h3>
          <div className="row wrap" style={{ gap: 8 }}>
            <Select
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
            </Select>
            <Select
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
            </Select>
          </div>
        </div>

        {pastAttempts.length === 0 ? (
          <EmptyState
            title="No quiz attempts match the selected filter"
            description="Start an adaptive quiz above to record your first graded attempt."
          />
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
                          <Badge tone="neutral">{a.difficulty}</Badge>
                        </td>
                        <td>
                          <Badge
                            tone={
                              a.scorePercent >= 75
                                ? "success"
                                : a.scorePercent >= 50
                                ? "warning"
                                : "danger"
                            }
                          >
                            {a.scorePercent}% ({a.correctCount}/{a.totalQuestions})
                          </Badge>
                        </td>
                        <td>{a.timeTakenSec}s</td>
                        <td>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setExpandedAttemptId(isExpanded ? null : a.id)}
                          >
                            {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}{" "}
                            {isExpanded ? "Hide" : "Review"}
                          </Button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr>
                          <td colSpan={6} style={{ background: "var(--bg-page)" }}>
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
      </Card>
    </>
  );
}
