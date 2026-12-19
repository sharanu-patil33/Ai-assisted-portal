import React from "react";
import {
  ArrowRight,
  BookOpen,
  ClipboardCheck,
  Compass,
  MessageSquare,
  CheckCircle2,
} from "lucide-react";
import { Badge, Button, Card } from "../components/ui";
import PublicHeader from "../components/PublicHeader";

export default function LandingPage({ onNavigateView }) {
  function scrollToFeatures() {
    const el = document.getElementById("features");
    if (el) el.scrollIntoView({ behavior: "smooth" });
  }

  return (
    <div style={{ minHeight: "100vh", background: "var(--bg-page)", color: "var(--text)" }}>
      <PublicHeader activeView="landing" onNavigate={onNavigateView} />

      <section className="landing-section" style={{ paddingTop: 56, paddingBottom: 40 }}>
        <div className="grid-2" style={{ alignItems: "center", gap: 36 }}>
          <div>
            <Badge tone="burgundy">Course-Grounded Academic Platform</Badge>
            <h1
              style={{
                margin: "14px 0 12px",
                fontSize: "clamp(1.9rem, 4vw, 2.75rem)",
                lineHeight: 1.15,
                letterSpacing: "-0.025em",
                color: "var(--text)",
              }}
            >
              Learning that adapts to the way you learn.
            </h1>
            <p style={{ margin: "0 0 24px", fontSize: "1.02rem", color: "var(--text-secondary)", maxWidth: 540 }}>
              Learn smarter with AI-powered academic assistance, adaptive assessments, and
              personalized learning recommendations built directly from your approved course syllabus.
            </p>
            <div className="row wrap" style={{ gap: 12 }}>
              <Button onClick={() => onNavigateView("register")}>
                Get Started <ArrowRight size={16} />
              </Button>
              <Button variant="outline" onClick={scrollToFeatures}>
                Explore Features
              </Button>
            </div>
          </div>

          <Card style={{ padding: 24 }}>
            <div style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--primary)", marginBottom: 10 }}>
              PLATFORM WORKSPACE PREVIEW
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="card-subtle">
                <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>
                  1. Grounded Course Q&A with Citations
                </div>
                <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: 3 }}>
                  Answers cite the exact uploaded lecture PDF or slide page number and decline off-syllabus prompts.
                </div>
              </div>
              <div className="card-subtle">
                <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>
                  2. Adaptive Practice & Mastery Tracking
                </div>
                <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: 3 }}>
                  Quiz difficulty adjusts automatically using recent attempts and topic mastery progress.
                </div>
              </div>
              <div className="card-subtle">
                <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>
                  3. Prerequisite-Aware Study Recommendations
                </div>
                <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: 3 }}>
                  Highlights foundational prerequisites before advancing to complex course topics.
                </div>
              </div>
            </div>
          </Card>
        </div>
      </section>

      <section id="features" className="landing-section" style={{ borderTop: "1px solid var(--border)" }}>
        <div style={{ marginBottom: 24 }}>
          <h2 style={{ margin: "0 0 6px", fontSize: "1.45rem" }}>How the platform works</h2>
          <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: "0.92rem" }}>
            A straightforward workflow connecting course materials, AI study support, and measurable mastery.
          </p>
        </div>

        <div className="grid-3">
          <Card>
            <BookOpen size={20} color="var(--primary)" />
            <h3 style={{ margin: "10px 0 6px", fontSize: "1rem" }}>AI Learning Assistant</h3>
            <p style={{ margin: 0, fontSize: "0.86rem", color: "var(--text-secondary)" }}>
              Students ask syllabus questions, request simpler or deeper explanations, and inspect verified page citations.
            </p>
          </Card>

          <Card>
            <ClipboardCheck size={20} color="var(--primary)" />
            <h3 style={{ margin: "10px 0 6px", fontSize: "1rem" }}>Adaptive Assessments</h3>
            <p style={{ margin: 0, fontSize: "0.86rem", color: "var(--text-secondary)" }}>
              Faculty generate and review topic MCQs before publication; students receive adaptive difficulty and missed-question retries.
            </p>
          </Card>

          <Card>
            <Compass size={20} color="var(--primary)" />
            <h3 style={{ margin: "10px 0 6px", fontSize: "1rem" }}>Personalized Recommendations</h3>
            <p style={{ margin: 0, fontSize: "0.86rem", color: "var(--text-secondary)" }}>
              Ranks weak topics, unmet prerequisites, and overdue revision reminders with one-click links back to materials and practice.
            </p>
          </Card>
        </div>
      </section>

      <section id="about" className="landing-section" style={{ borderTop: "1px solid var(--border)" }}>
        <div className="grid-2">
          <Card>
            <h3 style={{ margin: "0 0 10px", fontSize: "1.08rem" }}>For Students</h3>
            <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 8, fontSize: "0.88rem", color: "var(--text-muted)" }}>
              <li>Track topic mastery, quiz accuracy, and study consistency in one dashboard.</li>
              <li>Ask questions grounded exclusively in your course materials.</li>
              <li>Review graded quiz explanations and flag unclear items for instructor review.</li>
            </ul>
          </Card>

          <Card>
            <h3 style={{ margin: "0 0 10px", fontSize: "1.08rem" }}>For Teachers</h3>
            <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 8, fontSize: "0.88rem", color: "var(--text-muted)" }}>
              <li>Upload PDF, DOCX, PPTX, or TXT materials with version control and visibility controls.</li>
              <li>Generate grounded MCQ drafts and approve or edit every question before student release.</li>
              <li>Inspect class score distributions, struggling topics, doubt hotspots, and CSV reports.</li>
            </ul>
          </Card>
        </div>
      </section>

      <section className="landing-section" style={{ borderTop: "1px solid var(--border)" }}>
        <Card style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16 }}>
          <div>
            <h2 style={{ margin: "0 0 4px", fontSize: "1.25rem" }}>Ready to start studying or teaching?</h2>
            <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--text-secondary)" }}>
              Create a student account or sign in with your institutional credentials.
            </p>
          </div>
          <div className="row wrap" style={{ gap: 10 }}>
            <Button variant="outline" onClick={() => onNavigateView("login")}>
              Login
            </Button>
            <Button onClick={() => onNavigateView("register")}>
              <CheckCircle2 size={15} /> Get Started
            </Button>
          </div>
        </Card>
      </section>

      <footer
        style={{
          borderTop: "1px solid var(--border)",
          padding: "20px",
          textAlign: "center",
          fontSize: "0.82rem",
          color: "var(--text-secondary)",
        }}
      >
        AI-Assisted Personalized Learning System — Course-Grounded Study & Mastery Platform
      </footer>
    </div>
  );
}
