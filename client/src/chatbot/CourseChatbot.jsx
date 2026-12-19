// client/src/chatbot/CourseChatbot.jsx
// FR-08 to FR-12 & FR-24: Course AI Assistant with verified { fileName, pageNumber } citations,
// out-of-scope detection, one-click Explain Simpler / Go Deeper / Another Example, follow-up input,
// safe code block rendering, and answer flagging.
import React, { useEffect, useState } from "react";
import {
  Send,
  MessageSquare,
  AlertTriangle,
  FileCheck2,
  ThumbsUp,
  Flag,
  Trash2,
} from "lucide-react";
import { assistantApi, feedbackApi } from "../services/platformService";
import { getFriendlyErrorMessage } from "../services/errorMessages";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  Select,
} from "../components/ui";

function renderInlineCode(text) {
  const parts = String(text || "").split(/(`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          style={{
            background: "var(--surface-muted)",
            border: "1px solid var(--border)",
            padding: "1px 5px",
            borderRadius: 4,
            fontSize: "0.84em",
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
          }}
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function FormattedAssistantText({ text }) {
  const blocks = String(text || "").split(/(```[\s\S]*?```)/g);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: "0.92rem" }}>
      {blocks.map((block, idx) => {
        if (block.startsWith("```") && block.endsWith("```")) {
          const inner = block.slice(3, -3).replace(/^[a-zA-Z0-9_+-]+\n/, "").trim();
          return (
            <pre
              key={idx}
              style={{
                margin: 0,
                padding: "10px 12px",
                borderRadius: "var(--radius-md)",
                background: "#FAF9F7",
                border: "1px solid var(--border)",
                overflowX: "auto",
                fontSize: "0.82rem",
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
              }}
            >
              <code>{inner}</code>
            </pre>
          );
        }
        if (!block.trim()) return null;
        return (
          <div key={idx} style={{ whiteSpace: "pre-line" }}>
            {renderInlineCode(block)}
          </div>
        );
      })}
    </div>
  );
}

export default function CourseChatbot({ course, suggestedPrompt = null, onActivityLogged }) {
  const [history, setHistory] = useState([]);
  const [question, setQuestion] = useState("");
  const [explanationLevel, setExplanationLevel] = useState("standard");
  const [followUpText, setFollowUpText] = useState("");
  const [loading, setLoading] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState("");
  const [flagStatus, setFlagStatus] = useState("");
  const [flaggingMsgId, setFlaggingMsgId] = useState(null);
  const [flagReason, setFlagReason] = useState("Incomplete or unclear explanation");

  async function loadHistory() {
    setError("");
    try {
      const res = await assistantApi.history(course.id);
      setHistory(res.history || []);
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "chatbot"));
    }
  }

  useEffect(() => {
    if (suggestedPrompt && suggestedPrompt.suggestedPrompt) {
      setQuestion(suggestedPrompt.suggestedPrompt);
    }
  }, [suggestedPrompt]);

  useEffect(() => {
    setError("");
    setFlagStatus("");
    setFlaggingMsgId(null);
    loadHistory();
  }, [course.id]);

  async function handleAsk(e) {
    e.preventDefault();
    if (loading || !question.trim()) return;
    setLoading(true);
    setError("");
    setFlagStatus("");
    try {
      const res = await assistantApi.ask(course.id, {
        question: question.trim(),
        explanationLevel,
      });
      setHistory(res.history || []);
      setQuestion("");
      if (onActivityLogged) onActivityLogged();
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "chatbot"));
    } finally {
      setLoading(false);
    }
  }

  async function handleFollowUp(mode, message = "") {
    if (loading || history.length === 0) return;
    if (mode === "follow_up" && !message.trim()) return;
    setLoading(true);
    setError("");
    try {
      const res = await assistantApi.followUp(course.id, {
        mode,
        message: message.trim(),
      });
      if (res.answered) {
        setHistory(res.history || []);
        if (mode === "follow_up") setFollowUpText("");
        if (onActivityLogged) onActivityLogged();
      } else {
        setError(
          res.reason
            ? getFriendlyErrorMessage(res.reason, "chatbot")
            : "Follow-up could not be answered from course material."
        );
      }
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "chatbot"));
    } finally {
      setLoading(false);
    }
  }

  async function submitFeedback(msg, rating, customReason = "") {
    setError("");
    try {
      await feedbackApi.submit(course.id, {
        targetType: "AI_ANSWER",
        targetId: msg.id || `msg-${Date.now()}`,
        rating,
        reason: customReason,
        excerpt: (msg.text || "").slice(0, 180),
      });
      setFlagStatus(
        rating === "flag"
          ? "Answer flagged and sent to the teacher review queue."
          : "Feedback recorded."
      );
      setFlaggingMsgId(null);
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "feedback"));
    }
  }

  async function handleClear() {
    if (loading || clearing) return;
    setClearing(true);
    setError("");
    try {
      await assistantApi.clearHistory(course.id);
      setHistory([]);
      setFlagStatus("");
      setFlaggingMsgId(null);
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "chatbot"));
    } finally {
      setClearing(false);
    }
  }

  const topics = (course.units || []).flatMap((u) => u.topics || []);
  const topicTitleMap = new Map(topics.map((t) => [t.id, t.title]));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: "1.04rem", color: "var(--text)", display: "flex", alignItems: "center", gap: 7 }}>
              <MessageSquare size={17} color="var(--primary)" />
              Course AI Assistant — {course.code}
            </h3>
            <p style={{ margin: "3px 0 0", fontSize: "0.85rem", color: "var(--text-secondary)" }}>
              Grounded strictly in approved materials for {course.title}. Every reply cites source files and page numbers.
            </p>
          </div>
          {history.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleClear}
              disabled={loading || clearing}
            >
              <Trash2 size={14} /> {clearing ? "Clearing..." : "Clear Chat"}
            </Button>
          )}
        </div>

        <form onSubmit={handleAsk} style={{ marginTop: 14, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end" }}>
          <div style={{ flex: "1 1 320px" }}>
            <FormField label="Your course question" htmlFor="assistant-question-input" required>
              <Input
                id="assistant-question-input"
                placeholder="Ask a course question (e.g. How does finally work in exception handling?)"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                disabled={loading}
              />
            </FormField>
          </div>
          <div style={{ width: 170 }}>
            <FormField label="Explanation depth" htmlFor="assistant-level-select">
              <Select
                id="assistant-level-select"
                value={explanationLevel}
                onChange={(e) => setExplanationLevel(e.target.value)}
                disabled={loading}
              >
                <option value="simple">Simple level</option>
                <option value="standard">Standard level</option>
                <option value="deep">Deep level</option>
              </Select>
            </FormField>
          </div>
          <Button type="submit" disabled={loading || !question.trim()}>
            <Send size={15} /> {loading ? "Thinking..." : "Ask Assistant"}
          </Button>
        </form>

        <div className="row wrap" style={{ gap: 8, marginTop: 12 }}>
          <span style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
            Suggested:
          </span>
          {[
            "How does encapsulation protect fields?",
            "Difference between checked and unchecked exceptions",
            "How does inheritance support runtime polymorphism?",
          ].map((sample) => (
            <Button
              key={sample}
              variant="outline"
              size="sm"
              onClick={() => setQuestion(sample)}
            >
              {sample}
            </Button>
          ))}
        </div>
      </Card>

      <ErrorState message={error} onDismiss={() => setError("")} />
      {flagStatus && <div className="alert alert-info">{flagStatus}</div>}

      <Card style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {history.length === 0 ? (
          <EmptyState
            title={`Ready for questions on ${course.code}`}
            description="Ask any syllabus question above to receive a cited explanation from your course materials."
          />
        ) : (
          history.map((turn, idx) => {
            if (turn.role === "student") {
              return (
                <div
                  key={turn.id || idx}
                  style={{
                    alignSelf: "flex-end",
                    maxWidth: "82%",
                    background: "var(--primary)",
                    color: "#ffffff",
                    padding: "10px 14px",
                    borderRadius: "var(--radius-lg)",
                    fontSize: "0.91rem",
                  }}
                >
                  {turn.text}
                </div>
              );
            }

            const isOutOfScope = turn.answered === false || turn.inScope === false;
            return (
              <Card
                subtle
                key={turn.id || idx}
                style={{
                  maxWidth: "92%",
                  borderColor: isOutOfScope ? "var(--amber-border)" : "var(--border)",
                  background: isOutOfScope ? "var(--amber-soft)" : "var(--surface)",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 8, flexWrap: "wrap" }}>
                  <div className="row wrap" style={{ gap: 6 }}>
                    {isOutOfScope ? (
                      <Badge tone="warning">
                        <AlertTriangle size={12} /> Out of Scope
                      </Badge>
                    ) : (
                      <Badge tone="burgundy">Grounded Answer</Badge>
                    )}
                    {turn.detectedTopicId && (
                      <Badge tone="neutral">
                        Topic: {topicTitleMap.get(turn.detectedTopicId) || turn.detectedTopicId}
                      </Badge>
                    )}
                  </div>

                  {!isOutOfScope && (
                    <div className="row" style={{ gap: 6 }}>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => submitFeedback(turn, "up")}
                        title="Helpful"
                      >
                        <ThumbsUp size={13} />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          const key = turn.id || `idx-${idx}`;
                          setFlaggingMsgId(flaggingMsgId === key ? null : key);
                          setFlagReason("Incomplete or unclear explanation");
                        }}
                        title="Flag inaccurate answer"
                      >
                        <Flag size={13} /> Flag
                      </Button>
                    </div>
                  )}
                </div>

                {flaggingMsgId === (turn.id || `idx-${idx}`) && (
                  <div
                    style={{
                      display: "flex",
                      gap: 8,
                      flexWrap: "wrap",
                      marginBottom: 10,
                      padding: 10,
                      background: "var(--bg-page)",
                      border: "1px solid var(--border)",
                      borderRadius: "var(--radius-md)",
                    }}
                  >
                    <Input
                      style={{ flex: "1 1 220px" }}
                      value={flagReason}
                      onChange={(e) => setFlagReason(e.target.value)}
                      placeholder="Describe the issue with this explanation"
                    />
                    <Button
                      size="sm"
                      onClick={() => submitFeedback(turn, "flag", flagReason)}
                    >
                      Submit Flag
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setFlaggingMsgId(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                )}

                <FormattedAssistantText text={turn.text} />

                {turn.example && (
                  <div
                    style={{
                      marginTop: 10,
                      padding: "8px 12px",
                      background: "var(--bg-page)",
                      borderLeft: "3px solid var(--primary)",
                      borderRadius: 4,
                      fontSize: "0.86rem",
                      color: "var(--text-muted)",
                    }}
                  >
                    <strong>Example:</strong> {turn.example}
                  </div>
                )}

                {Array.isArray(turn.citations) && turn.citations.length > 0 && (
                  <div className="row wrap" style={{ marginTop: 10, gap: 6 }}>
                    {turn.citations.map((c, cIdx) => (
                      <Badge key={`${c.fileName}-${c.pageNumber}-${cIdx}`} tone="success">
                        <FileCheck2 size={12} /> {c.fileName} — Page {c.pageNumber}
                      </Badge>
                    ))}
                  </div>
                )}
              </Card>
            );
          })
        )}

        {history.length > 0 && (
          <div
            style={{
              marginTop: 6,
              paddingTop: 14,
              borderTop: "1px solid var(--border)",
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <div className="row wrap" style={{ gap: 8 }}>
              <Button
                variant="outline"
                size="sm"
                disabled={loading}
                onClick={() => handleFollowUp("simpler")}
              >
                Explain Simpler
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={loading}
                onClick={() => handleFollowUp("deeper")}
              >
                Go Deeper
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={loading}
                onClick={() => handleFollowUp("another_example")}
              >
                Another Example
              </Button>
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <div style={{ flex: "1 1 260px" }}>
                <Input
                  placeholder="Ask a follow-up question about this explanation..."
                  value={followUpText}
                  onChange={(e) => setFollowUpText(e.target.value)}
                  disabled={loading}
                  aria-label="Follow-up question"
                />
              </div>
              <Button
                disabled={loading || !followUpText.trim()}
                onClick={() => handleFollowUp("follow_up", followUpText)}
              >
                Follow Up
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
