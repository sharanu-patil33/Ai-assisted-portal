// client/src/quizzes/TeacherQuizBankView.jsx
import React, { useEffect, useState } from "react";
import { Sparkles, Check, X, Edit3 } from "lucide-react";
import { quizzesApi, feedbackApi, materialsApi } from "../services/platformService";
import { getFriendlyErrorMessage } from "../services/errorMessages";

export default function TeacherQuizBankView({
  course,
  topics,
  topicMap,
  selectedTopicId,
  onSelectTopic,
  onError,
  onNotice,
}) {
  const [bankQuestions, setBankQuestions] = useState([]);
  const [courseMaterials, setCourseMaterials] = useState([]);
  const [selectedMaterialId, setSelectedMaterialId] = useState("");
  const [pendingFeedbackReview, setPendingFeedbackReview] = useState(null);
  const [teacherReviewNote, setTeacherReviewNote] = useState("Reviewed and updated");
  const [submittingReviewNote, setSubmittingReviewNote] = useState(false);
  const [feedbackItems, setFeedbackItems] = useState([]);
  const [genCount, setGenCount] = useState(3);
  const [genDifficulty, setGenDifficulty] = useState("medium");
  const [generating, setGenerating] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editPrompt, setEditPrompt] = useState("");
  const [editOptions, setEditOptions] = useState(["", "", "", ""]);
  const [editCorrectIndex, setEditCorrectIndex] = useState(0);
  const [editExplanation, setEditExplanation] = useState("");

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
      onError(getFriendlyErrorMessage(err, "quiz"));
    }
  }

  useEffect(() => {
    loadTeacherData();
  }, [course.id]);

  async function handleGenerateMcqs(e) {
    e.preventDefault();
    if (generating) return;
    setGenerating(true);
    onError("");
    onNotice("");
    try {
      const res = await quizzesApi.generate(course.id, {
        topicId: selectedTopicId,
        materialId: selectedMaterialId || null,
        count: Number(genCount),
        difficulty: genDifficulty,
      });
      onNotice(`Generated ${res.questions.length} MCQs into the teacher review queue.`);
      await loadTeacherData();
    } catch (err) {
      onError(getFriendlyErrorMessage(err, "quiz_generate"));
    } finally {
      setGenerating(false);
    }
  }

  async function handleReviewQuestion(questionId, decision, edits = {}) {
    onError("");
    try {
      await quizzesApi.reviewQuestion(course.id, questionId, { decision, edits });
      setEditingId(null);
      await loadTeacherData();
    } catch (err) {
      onError(getFriendlyErrorMessage(err, "quiz"));
    }
  }

  function openFeedbackReviewPrompt(feedbackId, status, disableTarget = false) {
    onError("");
    setPendingFeedbackReview({ feedbackId, status, disableTarget });
    setTeacherReviewNote("Reviewed and updated");
  }

  async function handleReviewFeedbackConfirm() {
    if (!pendingFeedbackReview || submittingReviewNote) return;
    onError("");
    setSubmittingReviewNote(true);
    try {
      await feedbackApi.review(course.id, pendingFeedbackReview.feedbackId, {
        status: pendingFeedbackReview.status,
        teacherNote: teacherReviewNote.trim(),
        disableTarget: pendingFeedbackReview.disableTarget,
      });
      setPendingFeedbackReview(null);
      setTeacherReviewNote("Reviewed and updated");
      await loadTeacherData();
    } catch (err) {
      onError(getFriendlyErrorMessage(err, "feedback"));
    } finally {
      setSubmittingReviewNote(false);
    }
  }

  return (
    <>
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
                onSelectTopic(e.target.value);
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
                      setEditOptions(
                        Array.isArray(q.options) && q.options.length === 4 ? [...q.options] : ["", "", "", ""]
                      );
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
                        onClick={() =>
                          openFeedbackReviewPrompt(
                            fb.id,
                            "CORRECTED",
                            fb.targetType === "QUIZ_QUESTION"
                          )
                        }
                      >
                        Correct / Disable
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => openFeedbackReviewPrompt(fb.id, "RESOLVED", false)}
                      >
                        Resolve
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => openFeedbackReviewPrompt(fb.id, "DISMISSED", false)}
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
                {pendingFeedbackReview && pendingFeedbackReview.feedbackId === fb.id && (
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
                      Optional teacher resolution note ({pendingFeedbackReview.status})
                    </label>
                    <input
                      className="input"
                      value={teacherReviewNote}
                      onChange={(e) => setTeacherReviewNote(e.target.value)}
                      placeholder="Reviewed and updated"
                    />
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={submittingReviewNote}
                        onClick={handleReviewFeedbackConfirm}
                      >
                        {submittingReviewNote ? "Saving..." : "Confirm Review"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={submittingReviewNote}
                        onClick={() => setPendingFeedbackReview(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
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
    </>
  );
}
