// client/src/quizzes/TeacherQuizBankView.jsx
import React, { useEffect, useState } from "react";
import { Sparkles, Check, X, Edit3 } from "lucide-react";
import { quizzesApi, feedbackApi, materialsApi } from "../services/platformService";
import { getFriendlyErrorMessage } from "../services/errorMessages";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FormField,
  Input,
  Select,
} from "../components/ui";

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
        <h3 style={{ margin: "0 0 12px", fontSize: "1.02rem", color: "var(--text)", display: "flex", alignItems: "center", gap: 7 }}>
          <Sparkles size={17} color="var(--primary)" /> Generate Grounded MCQs from Course Content
        </h3>
        <div className="grid-4" style={{ alignItems: "end" }}>
          <FormField label="Topic" htmlFor="gen-mcq-topic" required>
            <Select
              id="gen-mcq-topic"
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
            </Select>
          </FormField>

          <FormField label="Approved material" htmlFor="gen-mcq-material" optional>
            <Select
              id="gen-mcq-material"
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
            </Select>
          </FormField>

          <FormField label="Difficulty & question count" htmlFor="gen-mcq-difficulty" required>
            <div style={{ display: "flex", gap: 8 }}>
              <Select
                id="gen-mcq-difficulty"
                value={genDifficulty}
                onChange={(e) => setGenDifficulty(e.target.value)}
                disabled={generating}
              >
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </Select>
              <Input
                type="number"
                min={1}
                max={10}
                style={{ width: 82 }}
                placeholder="3"
                value={genCount}
                onChange={(e) => setGenCount(e.target.value)}
                disabled={generating}
                aria-label="Number of questions"
              />
            </div>
          </FormField>

          <Button type="submit" disabled={generating}>
            <Sparkles size={15} /> {generating ? "Generating..." : "Generate MCQs"}
          </Button>
        </div>
      </form>

      <Card>
        <h3 style={{ margin: "0 0 12px", fontSize: "1.02rem", color: "var(--text)" }}>
          Question Bank & Teacher Approval Queue ({bankQuestions.length})
        </h3>
        {bankQuestions.length === 0 ? (
          <EmptyState
            title="No questions in the bank yet"
            description="Generate grounded MCQs from your indexed course materials above."
          />
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {bankQuestions.map((q) => (
              <Card subtle key={q.id}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                  <div className="row wrap" style={{ gap: 6 }}>
                    <Badge
                      tone={
                        q.status === "APPROVED"
                          ? "success"
                          : q.status === "REJECTED"
                          ? "danger"
                          : "warning"
                      }
                    >
                      {q.status}
                    </Badge>
                    <Badge tone="neutral">{q.difficulty}</Badge>
                    <Badge tone="burgundy">
                      {topicMap.get(q.topicId)?.title || q.topicId}
                    </Badge>
                  </div>

                  <div className="row" style={{ gap: 6 }}>
                    {q.status !== "APPROVED" && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleReviewQuestion(q.id, "APPROVE")}
                      >
                        <Check size={13} /> Approve
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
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
                    </Button>
                    {q.status !== "REJECTED" && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleReviewQuestion(q.id, "REJECT")}
                      >
                        <X size={13} /> Reject
                      </Button>
                    )}
                  </div>
                </div>

                {editingId === q.id ? (
                  <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
                    <FormField label="Question prompt" required>
                      <Input
                        value={editPrompt}
                        onChange={(e) => setEditPrompt(e.target.value)}
                        placeholder="Enter question text"
                      />
                    </FormField>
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
                          <Input
                            value={opt}
                            onChange={(e) => {
                              const next = [...editOptions];
                              next[optIdx] = e.target.value;
                              setEditOptions(next);
                            }}
                            placeholder={`Enter option ${optIdx + 1}`}
                          />
                        </div>
                      ))}
                    </div>
                    <FormField label="Explanation" required>
                      <Input
                        value={editExplanation}
                        onChange={(e) => setEditExplanation(e.target.value)}
                        placeholder="Explain why the selected answer is correct"
                      />
                    </FormField>
                    <div className="row" style={{ gap: 8 }}>
                      <Button
                        size="sm"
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
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => setEditingId(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div style={{ fontWeight: 600, marginTop: 8, fontSize: "0.92rem" }}>{q.prompt}</div>
                )}

                <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginTop: 6 }}>
                  Correct: <strong>{q.options[q.correctIndex]}</strong> • Source: {q.sourceFile} (p. {q.sourcePage})
                </div>
              </Card>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <h3 style={{ margin: "0 0 12px", fontSize: "1.02rem", color: "var(--text)" }}>
          Student Feedback & Flagged Items Review Queue ({feedbackItems.length})
        </h3>
        {feedbackItems.length === 0 ? (
          <EmptyState title="No feedback flags submitted for this course" />
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {feedbackItems.map((fb) => (
              <Card subtle key={fb.id}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <div className="row" style={{ gap: 6 }}>
                    <Badge tone="neutral">{fb.targetType}</Badge>
                    <Badge tone={fb.status === "PENDING" ? "warning" : "success"}>
                      {fb.status}
                    </Badge>
                  </div>
                  {fb.status === "PENDING" && (
                    <div className="row wrap" style={{ gap: 6 }}>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          openFeedbackReviewPrompt(
                            fb.id,
                            "CORRECTED",
                            fb.targetType === "QUIZ_QUESTION"
                          )
                        }
                      >
                        Correct / Disable
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openFeedbackReviewPrompt(fb.id, "RESOLVED", false)}
                      >
                        Resolve
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openFeedbackReviewPrompt(fb.id, "DISMISSED", false)}
                      >
                        Dismiss
                      </Button>
                    </div>
                  )}
                </div>
                {pendingFeedbackReview && pendingFeedbackReview.feedbackId === fb.id && (
                  <div
                    style={{
                      marginTop: 10,
                      padding: 10,
                      borderRadius: "var(--radius-md)",
                      border: "1px solid var(--border)",
                      background: "var(--surface)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                    }}
                  >
                    <label className="label" style={{ margin: 0, fontSize: "0.8rem" }}>
                      Optional teacher resolution note ({pendingFeedbackReview.status})
                    </label>
                    <Input
                      value={teacherReviewNote}
                      onChange={(e) => setTeacherReviewNote(e.target.value)}
                      placeholder="Enter a short resolution note"
                    />
                    <div className="row" style={{ gap: 8 }}>
                      <Button
                        size="sm"
                        disabled={submittingReviewNote}
                        onClick={handleReviewFeedbackConfirm}
                      >
                        {submittingReviewNote ? "Saving..." : "Confirm Review"}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={submittingReviewNote}
                        onClick={() => setPendingFeedbackReview(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
                <div style={{ fontSize: "0.88rem", marginTop: 6 }}>
                  <strong>Reason:</strong> {fb.reason || fb.rating}
                </div>
                {fb.excerpt && (
                  <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginTop: 4 }}>
                    Excerpt: “{fb.excerpt}”
                  </div>
                )}
                {fb.teacherNote && (
                  <div style={{ fontSize: "0.8rem", color: "var(--green)", marginTop: 4 }}>
                    Teacher note: {fb.teacherNote}
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}
