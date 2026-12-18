// client/src/dashboards/AdminPanel.jsx
// FR-01, FR-02, SEC-01, SEC-08: Administrator Account Provisioning, Role & Audit Log Management

import React, { useEffect, useState } from "react";
import { ShieldCheck, UserPlus } from "lucide-react";
import { authApi } from "../services/platformService";
import { getFriendlyErrorMessage } from "../services/errorMessages";

export default function AdminPanel({ currentUser = null }) {
  const [users, setUsers] = useState([]);
  const [logs, setLogs] = useState([]);
  const [error, setError] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState("Teacher");

  async function load() {
    setError("");
    try {
      const [uRes, lRes] = await Promise.all([authApi.listUsers(), authApi.auditLogs()]);
      setUsers(uRes.users || []);
      setLogs(lRes.logs || []);
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "admin"));
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleProvision(e) {
    e.preventDefault();
    setError("");
    setStatusMsg("");
    try {
      const res = await authApi.createUser({
        name: newName,
        email: newEmail,
        password: newPassword,
        role: newRole,
      });
      setStatusMsg(`Provisioned ${res.user.role} account: ${res.user.email}`);
      setNewName("");
      setNewEmail("");
      setNewPassword("");
      await load();
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "admin"));
    }
  }

  async function handleRoleChange(userId, role) {
    setError("");
    setStatusMsg("");
    try {
      await authApi.updateUser(userId, { role });
      await load();
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "admin"));
    }
  }

  async function handleToggleActive(user) {
    setError("");
    setStatusMsg("");
    try {
      await authApi.updateUser(user.id, { active: !user.active });
      await load();
    } catch (err) {
      setError(getFriendlyErrorMessage(err, "admin"));
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {error && <div className="alert alert-error">{error}</div>}
      {statusMsg && <div className="alert alert-success">{statusMsg}</div>}

      <div className="card">
        <h3 style={{ margin: "0 0 12px", fontSize: "1.02rem", color: "var(--navy)", display: "flex", alignItems: "center", gap: 7 }}>
          <UserPlus size={18} color="var(--blue)" /> Provision Teacher / Admin / Student Account
        </h3>
        <form
          onSubmit={handleProvision}
          style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10, alignItems: "end" }}
        >
          <div>
            <label className="label">Full Name</label>
            <input
              className="input"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Prof. S. Rao"
              required
            />
          </div>
          <div>
            <label className="label">Email</label>
            <input
              type="email"
              className="input"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="faculty@edu.local"
              required
            />
          </div>
          <div>
            <label className="label">Initial Password</label>
            <input
              type="password"
              className="input"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              minLength={8}
              placeholder="Min 8 chars + number"
              required
            />
          </div>
          <div>
            <label className="label">Role</label>
            <select className="select" value={newRole} onChange={(e) => setNewRole(e.target.value)}>
              <option value="Teacher">Teacher</option>
              <option value="Admin">Admin</option>
              <option value="Student">Student</option>
            </select>
          </div>
          <button type="submit" className="btn btn-primary">
            Provision User
          </button>
        </form>
      </div>

      <div className="card">
        <h3 style={{ margin: "0 0 12px", fontSize: "1.02rem", color: "var(--navy)", display: "flex", alignItems: "center", gap: 7 }}>
          <ShieldCheck size={18} color="var(--blue)" /> Platform Accounts & Role Management
        </h3>
        <div className="table-responsive">
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => {
              const isSelf = currentUser && u.id === currentUser.id;
              return (
                <tr key={u.id}>
                  <td style={{ fontWeight: 600 }}>{u.name}</td>
                  <td>{u.email}</td>
                  <td>
                    <select
                      className="select"
                      style={{ width: 130, padding: "4px 8px" }}
                      value={u.role}
                      disabled={isSelf}
                      onChange={(e) => handleRoleChange(u.id, e.target.value)}
                    >
                      <option value="Student">Student</option>
                      <option value="Teacher">Teacher</option>
                      <option value="Admin">Admin</option>
                    </select>
                  </td>
                  <td>
                    <span className={`badge ${u.active ? "badge-green" : "badge-red"}`}>
                      {u.active ? "Active" : "Suspended"}
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={isSelf}
                      onClick={() => handleToggleActive(u)}
                    >
                      {isSelf ? "Current Admin" : u.active ? "Deactivate" : "Activate"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>

      <div className="card">
        <h3 style={{ margin: "0 0 12px", fontSize: "1rem", color: "var(--navy)" }}>
          Recent Governance & Audit Logs
        </h3>
        {logs.length === 0 ? (
          <p style={{ color: "var(--text-subtle)", fontSize: "0.88rem", margin: 0 }}>
            No audit events recorded in this session yet.
          </p>
        ) : (
          <div className="table-responsive">
          <table className="table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Action</th>
                <th>Actor</th>
                <th>Target</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td>{new Date(l.createdAt).toLocaleString()}</td>
                  <td>
                    <span className="badge badge-navy">{l.action}</span>
                  </td>
                  <td>{l.actorId || "anonymous"}</td>
                  <td>{l.targetId || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </div>
    </div>
  );
}
