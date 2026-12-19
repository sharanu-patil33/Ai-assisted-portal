import React from "react";
import { BookOpen } from "lucide-react";
import { Button } from "./ui";

export default function PublicHeader({ activeView = "login", onNavigate }) {
  function navigateSection(view, sectionId = null) {
    if (onNavigate) onNavigate(view);
    if (sectionId) {
      setTimeout(() => {
        const el = document.getElementById(sectionId);
        if (el) el.scrollIntoView({ behavior: "smooth" });
      }, 60);
    }
  }

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <button
          type="button"
          className="brand"
          style={{ background: "transparent", border: "none", padding: 0, cursor: "pointer" }}
          onClick={() => navigateSection("landing")}
        >
          <span className="brand-mark">
            <BookOpen size={18} />
          </span>
          <span>AI-Assisted Personalized Learning</span>
        </button>

        <nav className="row wrap" style={{ gap: 6 }} aria-label="Public navigation">
          <Button
            variant={activeView === "landing" ? "outline" : "ghost"}
            size="sm"
            onClick={() => navigateSection("landing")}
          >
            Home
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigateSection("landing", "features")}
          >
            Features
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigateSection("landing", "about")}
          >
            About
          </Button>
          <Button
            variant={activeView === "login" ? "outline" : "ghost"}
            size="sm"
            onClick={() => navigateSection("login")}
          >
            Login
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => navigateSection("register")}
          >
            Get Started
          </Button>
        </nav>
      </div>
    </header>
  );
}
