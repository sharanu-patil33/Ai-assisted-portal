// client/src/components/CourseMaterialsPanel.jsx
// FR-05, FR-06, FR-07: Material Upload (PDF/DOCX/PPTX/TXT), Topic Tagging,
// Version Tracking, Hide/Restore, and PENDING/INDEXED/FAILED Ingestion Status.
import React, { useEffect, useRef, useState } from "react";
import { UploadCloud, Eye, EyeOff, RefreshCw, FileText, CheckCircle } from "lucide-react";
import { materialsApi } from "../services/platformService";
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
  Textarea,
} from "./ui";

function getStatusTone(status) {
  if (status === "INDEXED") return "success";
  if (status === "FAILED") return "danger";
  return "warning";
}

export default function CourseMaterialsPanel({
  course,
  user,
  highlightedMaterialId = null,
  highlightedTopicId = null,
  onCourseDataChanged,
}) {
  const isTeacherOrAdmin = user.role === "Teacher" || user.role === "Admin";
  const topics = (course.units || []).flatMap((u) =>
    (u.topics || []).map((t) => ({ ...t, unitTitle: u.title }))
  );

  const [materials, setMaterials] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [topicId, setTopicId] = useState(topics[0]?.id || "");
  const [file, setFile] = useState(null);
  const [fileName, setFileName] = useState("");
  const [contentText, setContentText] = useState("");
  const [isScanned, setIsScanned] = useState(false);
  const [updateMaterialId, setUpdateMaterialId] = useState("");
  const [uploading, setUploading] = useState(false);
  const mountedRef = useRef(true);
  const refreshTimerRef = useRef(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
    };
  }, []);

  async function loadMaterials() {
    setLoading(true);
    setError("");
    try {
      const res = await materialsApi.list(course.id);
      setMaterials(res.materials || []);
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "material"));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setTopicId(topics[0]?.id || "");
    loadMaterials();
    return () => {
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
    };
  }, [course.id]);

  async function handleUpload(e) {
    e.preventDefault();
    setError("");
    setNotice("");
    if (!topicId) {
      setError("Please select a topic for this material.");
      return;
    }
    if (!file && !fileName.trim()) {
      setError("Please attach a file (PDF/DOCX/PPTX/TXT) or enter a file name with study notes.");
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("topicId", topicId);
      formData.append("isScanned", String(isScanned));
      if (updateMaterialId) {
        formData.append("materialId", updateMaterialId);
      }
      if (file) {
        formData.append("file", file);
      } else {
        formData.append("fileName", fileName.trim());
      }
      if (contentText.trim()) {
        formData.append("contentText", contentText.trim());
      }

      const res = await materialsApi.upload(course.id, formData);
      setNotice(
        `Queued "${res.material.fileName}" (v${res.material.version}) for background ingestion.`
      );
      setFile(null);
      setFileName("");
      setContentText("");
      setUpdateMaterialId("");
      setIsScanned(false);

      await loadMaterials();
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
      }
      refreshTimerRef.current = setTimeout(() => {
        refreshTimerRef.current = null;
        if (mountedRef.current) {
          loadMaterials();
        }
      }, 350);
      if (onCourseDataChanged) onCourseDataChanged();
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "material_upload"));
    } finally {
      setUploading(false);
    }
  }

  async function toggleVisibility(mat) {
    setError("");
    try {
      await materialsApi.setVisibility(course.id, mat.id, !mat.active);
      await loadMaterials();
      if (onCourseDataChanged) onCourseDataChanged();
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "material"));
    }
  }

  async function handleMarkRead(mat) {
    setError("");
    try {
      const res = await materialsApi.recordRead(course.id, mat.topicId, mat.id);
      setNotice(
        res.deduplicated
          ? `Study progress for "${mat.fileName}" was already logged recently.`
          : `Recorded study progress for "${mat.fileName}".`
      );
      if (onCourseDataChanged) onCourseDataChanged();
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "material"));
    }
  }

  const topicMap = new Map(topics.map((t) => [t.id, t]));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <ErrorState message={error} onDismiss={() => setError("")} />
      {notice && <div className="alert alert-info">{notice}</div>}

      {isTeacherOrAdmin && (
        <form className="card" onSubmit={handleUpload}>
          <div style={{ marginBottom: 14 }}>
            <h3 style={{ margin: 0, fontSize: "1.02rem", color: "var(--text)" }}>
              Upload or Update Course Material
            </h3>
            <p style={{ margin: "3px 0 0", fontSize: "0.84rem", color: "var(--text-secondary)" }}>
              Supports PDF, DOCX, PPTX, and TXT. Uploaded documents are indexed automatically by topic.
            </p>
          </div>

          <div className="grid-3" style={{ marginBottom: 12 }}>
            <FormField label="Target topic" htmlFor="material-topic" required>
              <Select
                id="material-topic"
                value={topicId}
                onChange={(e) => setTopicId(e.target.value)}
              >
                {topics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField
              label="Choose a file"
              htmlFor="material-file-input"
              hint="PDF, DOCX, PPTX, or TXT"
            >
              <Input
                id="material-file-input"
                type="file"
                accept=".pdf,.docx,.pptx,.txt"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </FormField>

            <FormField label="Version target" htmlFor="material-version-target" optional>
              <Select
                id="material-version-target"
                value={updateMaterialId}
                onChange={(e) => setUpdateMaterialId(e.target.value)}
              >
                <option value="">New Material (v1)</option>
                {materials.map((m) => (
                  <option key={m.id} value={m.id}>
                    Update {m.fileName} (currently v{m.version})
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          {!file && (
            <div style={{ marginBottom: 12 }}>
              <FormField
                label="Material title / file name"
                htmlFor="material-filename-text"
                hint="Required only if you paste text notes instead of uploading a file."
              >
                <Input
                  id="material-filename-text"
                  placeholder="Enter material title (e.g. Lecture5_Interfaces.pdf)"
                  value={fileName}
                  onChange={(e) => setFileName(e.target.value)}
                />
              </FormField>
            </div>
          )}

          <div style={{ marginBottom: 12 }}>
            <FormField
              label="Lecture content text"
              htmlFor="material-content-text"
              optional
            >
              <Textarea
                id="material-content-text"
                rows={3}
                placeholder="Paste lecture notes or leave blank when uploading a binary file"
                value={contentText}
                onChange={(e) => setContentText(e.target.value)}
              />
            </FormField>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: "0.85rem", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={isScanned}
                onChange={(e) => setIsScanned(e.target.checked)}
              />
              Scanned PDF (route through OCR adapter)
            </label>

            <Button type="submit" disabled={uploading}>
              <UploadCloud size={16} />
              {uploading ? "Uploading..." : updateMaterialId ? "Upload New Version" : "Upload & Queue Ingestion"}
            </Button>
          </div>
        </form>
      )}

      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: "1.02rem", color: "var(--text)" }}>
            Course Materials & Ingestion Status
          </h3>
          <Button variant="outline" size="sm" onClick={loadMaterials} disabled={loading}>
            <RefreshCw size={14} /> Refresh
          </Button>
        </div>

        {materials.length === 0 ? (
          <EmptyState
            title="No materials uploaded for this course yet"
            description={
              isTeacherOrAdmin
                ? "Upload lecture notes or slides above to make them searchable by students."
                : "Your instructor has not published course materials yet."
            }
          />
        ) : (
          <div className="table-responsive">
            <table className="table">
              <thead>
                <tr>
                  <th>File</th>
                  <th>Topic</th>
                  <th>Version</th>
                  <th>Status</th>
                  <th>Chunks</th>
                  <th>Visibility</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {materials.map((m) => {
                  const isHighlighted =
                    (highlightedMaterialId && m.id === highlightedMaterialId) ||
                    (!highlightedMaterialId && highlightedTopicId && m.topicId === highlightedTopicId);
                  return (
                    <tr
                      key={m.id}
                      id={`material-row-${m.id}`}
                      style={{
                        opacity: m.active ? 1 : 0.55,
                        background: isHighlighted ? "var(--primary-soft)" : undefined,
                        outline: isHighlighted ? "2px solid var(--primary)" : undefined,
                      }}
                    >
                      <td>
                        <div className="row" style={{ gap: 6, fontWeight: 600 }}>
                          <FileText size={15} color="var(--primary)" />
                          <span>{m.fileName}</span>
                          {isHighlighted && <Badge tone="burgundy">Recommended</Badge>}
                        </div>
                        <div style={{ fontSize: "0.76rem", color: "var(--text-secondary)" }}>
                          {m.fileType} {m.isScanned ? "• Scanned (OCR)" : ""}
                        </div>
                        {m.errorReason && (
                          <div style={{ fontSize: "0.76rem", color: "var(--red)", marginTop: 2 }}>
                            {getFriendlyErrorMessage(m.errorReason, "material_process")}
                          </div>
                        )}
                      </td>
                      <td>{topicMap.get(m.topicId)?.title || m.topicId}</td>
                      <td>
                        <Badge tone="neutral">v{m.version}</Badge>
                      </td>
                      <td>
                        <Badge tone={getStatusTone(m.status)}>{m.status}</Badge>
                      </td>
                      <td>{m.chunkCount || 0}</td>
                      <td>
                        <Badge tone={m.active ? "burgundy" : "warning"}>
                          {m.active ? "Active" : "Hidden"}
                        </Badge>
                      </td>
                      <td>
                        {isTeacherOrAdmin ? (
                          <Button variant="outline" size="sm" onClick={() => toggleVisibility(m)}>
                            {m.active ? <EyeOff size={13} /> : <Eye size={13} />}
                            {m.active ? "Hide" : "Restore"}
                          </Button>
                        ) : (
                          <Button variant="outline" size="sm" onClick={() => handleMarkRead(m)}>
                            <CheckCircle size={13} /> Mark Studied
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
