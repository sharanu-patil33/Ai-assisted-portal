// client/src/quizzes/AttemptAnswerReviewList.jsx
import React from "react";

export default function AttemptAnswerReviewList({ answers = [] }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {answers.map((ans, idx) => {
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
              borderColor: ans.isCorrect ? "var(--green-border)" : "var(--red-border)",
              background: ans.isCorrect ? "var(--green-soft)" : "var(--red-soft)",
            }}
          >
            {hasCompleteSnapshot ? (
              <>
                <div style={{ fontWeight: 600, fontSize: "0.88rem" }}>
                  {idx + 1}. {ans.prompt}
                </div>
                <div style={{ fontSize: "0.82rem", marginTop: 4 }}>
                  <strong>Your Answer:</strong>{" "}
                  {ans.selectedIndex >= 0 ? ans.options[ans.selectedIndex] : "Not answered"}{" "}
                  {ans.isCorrect ? "✓" : `✗ (Correct: ${ans.options[ans.correctIndex]})`}
                </div>
                {ans.explanation && (
                  <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 4 }}>
                    <strong>Explanation:</strong> {ans.explanation}
                    {ans.sourceFile ? ` (${ans.sourceFile}, p. ${ans.sourcePage})` : ""}
                  </div>
                )}
              </>
            ) : (
              <div style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                <strong>Question {idx + 1} (Legacy migrated snapshot):</strong>{" "}
                {ans.isCorrect ? "Correct ✓" : "Incorrect ✗"} — Selected option #
                {Number(ans.selectedIndex) + 1}, Correct option #
                {Number(ans.correctIndex) + 1} (historical prompt text unavailable).
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
