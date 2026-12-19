// client/src/dashboards/TeacherPerformanceDetails.jsx
import React, { useState } from "react";
import { AlertTriangle, Plus, Users, HelpCircle, BookOpen } from "lucide-react";
import { Badge, Button, Card, DataTable, EmptyState, FormField, Input } from "../components/ui";

export default function TeacherPerformanceDetails({
  course,
  dashboard,
  onAddTopic,
}) {
  const [unitTitle, setUnitTitle] = useState("");
  const [topicTitle, setTopicTitle] = useState("");
  const [prerequisiteIds, setPrerequisiteIds] = useState([]);

  async function handleSubmitTopic(e) {
    e.preventDefault();
    const ok = await onAddTopic({
      unitTitle: unitTitle.trim() || undefined,
      topicTitle: topicTitle.trim(),
      prerequisiteTopicIds: prerequisiteIds,
    });
    if (ok) {
      setTopicTitle("");
      setUnitTitle("");
      setPrerequisiteIds([]);
    }
  }

  return (
    <>
      <div className="grid-2">
        <Card>
          <h3 style={{ margin: "0 0 12px", fontSize: "1rem", color: "var(--text)", display: "flex", alignItems: "center", gap: 7 }}>
            <AlertTriangle size={17} color="var(--amber)" /> Topic Difficulty & Concept Gaps
          </h3>
          {(dashboard.difficultyGaps || []).length === 0 ? (
            <EmptyState title="No topic gap diagnostics yet" />
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {(dashboard.difficultyGaps || []).map((gap) => (
                <Card subtle key={gap.topicId} style={{ padding: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <strong style={{ fontSize: "0.9rem" }}>{gap.topicTitle}</strong>
                    <div className="row" style={{ gap: 6 }}>
                      <Badge
                        tone={
                          gap.severity === "high"
                            ? "danger"
                            : gap.severity === "moderate" || gap.severity === "watch"
                            ? "warning"
                            : "success"
                        }
                      >
                        {gap.severity}
                      </Badge>
                      {gap.sampleConfidence === "low_sample" && (
                        <Badge tone="neutral">Low sample</Badge>
                      )}
                    </div>
                  </div>
                  <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: 6 }}>
                    <strong>Measured Facts:</strong> {gap.measuredFacts}
                  </div>
                  <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 4 }}>
                    <strong>Inferred Insight:</strong> {gap.inferredInsight}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <h3 style={{ margin: "0 0 12px", fontSize: "1rem", color: "var(--text)", display: "flex", alignItems: "center", gap: 7 }}>
            <HelpCircle size={17} color="var(--primary)" /> Most-Asked Doubts & Material Reach
          </h3>
          {dashboard.mostAskedDoubts.length === 0 ? (
            <p style={{ color: "var(--text-secondary)", fontSize: "0.88rem", margin: "0 0 12px" }}>
              No AI doubts logged yet.
            </p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 14 }}>
              {dashboard.mostAskedDoubts.map((d) => (
                <div
                  key={d.topicId}
                  className="card-subtle"
                  style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: 10 }}
                >
                  <span style={{ fontWeight: 600, fontSize: "0.88rem" }}>{d.topicTitle}</span>
                  <Badge tone="warning">{d.doubtCount} doubts</Badge>
                </div>
              ))}
            </div>
          )}

          <h4 style={{ margin: "12px 0 8px", fontSize: "0.9rem", color: "var(--text)", display: "flex", alignItems: "center", gap: 6 }}>
            <BookOpen size={15} color="var(--primary)" /> Material Engagement Effectiveness
          </h4>
          <DataTable
            rows={dashboard.materialEffectiveness || []}
            getRowKey={(m) => m.materialId}
            emptyTitle="No visible materials uploaded yet"
            columns={[
              { key: "title", header: "Material", render: (m) => <span style={{ fontWeight: 600 }}>{m.title}</span> },
              { key: "readsCount", header: "Reads" },
              { key: "uniqueReadersCount", header: "Readers" },
              {
                key: "topicAverageScore",
                header: "Topic Avg",
                render: (m) => (m.topicAverageScore === null ? "—" : `${m.topicAverageScore}%`),
              },
            ]}
          />
        </Card>
      </div>

      <Card>
        <h3 style={{ margin: "0 0 12px", fontSize: "1rem", color: "var(--text)" }}>
          Topic-Wise Class Performance
        </h3>
        <DataTable
          rows={dashboard.topicPerformance || []}
          getRowKey={(t) => t.topicId}
          emptyTitle="No topic performance metrics available"
          columns={[
            { key: "topicTitle", header: "Topic", render: (t) => <span style={{ fontWeight: 600 }}>{t.topicTitle}</span> },
            { key: "unitTitle", header: "Unit" },
            { key: "attemptsCount", header: "Attempts" },
            {
              key: "distinctStudentsCount",
              header: "Students",
              render: (t) => t.distinctStudentsCount ?? "—",
            },
            {
              key: "averageScore",
              header: "Average",
              render: (t) => (t.averageScore === null ? "—" : `${t.averageScore}%`),
            },
            { key: "doubtCount", header: "AI Doubts" },
            {
              key: "sampleConfidence",
              header: "Confidence",
              render: (t) => (
                <Badge tone={t.sampleConfidence === "sufficient" ? "success" : "neutral"}>
                  {t.sampleConfidence === "sufficient" ? "sufficient" : "low sample"}
                </Badge>
              ),
            },
            {
              key: "struggling",
              header: "Status",
              render: (t) => (
                <Badge tone={t.struggling ? "danger" : "success"}>
                  {t.struggling ? "Struggling" : "On Track"}
                </Badge>
              ),
            },
          ]}
        />
      </Card>

      <Card>
        <h3 style={{ margin: "0 0 12px", fontSize: "1rem", color: "var(--text)", display: "flex", alignItems: "center", gap: 7 }}>
          <Users size={17} color="var(--primary)" /> Enrolled Student Performance Roster (
          {(dashboard.studentPerformanceTable || []).length})
        </h3>
        <DataTable
          rows={dashboard.studentPerformanceTable || []}
          getRowKey={(s) => s.studentId}
          emptyTitle="No enrolled students match the current filter"
          columns={[
            {
              key: "studentName",
              header: "Student",
              render: (s) => (
                <>
                  <div style={{ fontWeight: 600 }}>{s.studentName}</div>
                  <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>{s.studentEmail}</div>
                </>
              ),
            },
            {
              key: "avgScore",
              header: "Quiz Avg",
              render: (s) => (
                <Badge
                  tone={
                    s.avgScore >= 75
                      ? "success"
                      : s.avgScore >= 50 || s.attemptsCount === 0
                      ? "neutral"
                      : "danger"
                  }
                >
                  {s.attemptsCount > 0 ? `${s.avgScore}%` : "No quizzes"}
                </Badge>
              ),
            },
            { key: "overallMastery", header: "Mastery Avg", render: (s) => `${s.overallMastery}%` },
            { key: "attemptsCount", header: "Attempts" },
            { key: "completedTopics", header: "Completed" },
            {
              key: "weakTopicTitles",
              header: "Weak Topics",
              render: (s) =>
                s.weakTopicTitles.length > 0 ? (
                  <Badge tone="danger">{s.weakTopicTitles.join(", ")}</Badge>
                ) : (
                  <Badge tone="success">None</Badge>
                ),
            },
            {
              key: "lastActiveAt",
              header: "Last Active",
              render: (s) => (
                <span style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                  {s.lastActiveAt ? new Date(s.lastActiveAt).toLocaleDateString() : "Never"}
                </span>
              ),
            },
          ]}
        />
      </Card>

      <form className="card no-print" onSubmit={handleSubmitTopic}>
        <h3 style={{ margin: "0 0 12px", fontSize: "0.98rem", color: "var(--text)" }}>
          Add Syllabus Topic to {course.code}
        </h3>
        <div className="grid-3" style={{ alignItems: "end" }}>
          <FormField label="Unit title" htmlFor="add-topic-unit" optional>
            <Input
              id="add-topic-unit"
              placeholder="Enter unit title (e.g. Unit 3: Multithreading)"
              value={unitTitle}
              onChange={(e) => setUnitTitle(e.target.value)}
            />
          </FormField>
          <FormField label="Topic title" htmlFor="add-topic-name" required>
            <Input
              id="add-topic-name"
              placeholder="Enter topic title (e.g. Synchronization & Locks)"
              value={topicTitle}
              onChange={(e) => setTopicTitle(e.target.value)}
              required
            />
          </FormField>
          {(course.units || []).flatMap((u) => u.topics || []).length > 0 && (
            <FormField label="Prerequisite topics" htmlFor="add-topic-prereqs" optional>
              <select
                id="add-topic-prereqs"
                multiple
                className="select"
                style={{ minHeight: 74 }}
                value={prerequisiteIds}
                onChange={(e) =>
                  setPrerequisiteIds(Array.from(e.target.selectedOptions, (o) => o.value))
                }
              >
                {(course.units || [])
                  .flatMap((u) => u.topics || [])
                  .map((tp) => (
                    <option key={tp.id} value={tp.id}>
                      {tp.title}
                    </option>
                  ))}
              </select>
            </FormField>
          )}
          <Button type="submit">
            <Plus size={15} /> Add Topic
          </Button>
        </div>
      </form>
    </>
  );
}
