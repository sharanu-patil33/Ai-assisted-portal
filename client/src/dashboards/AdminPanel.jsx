// client/src/dashboards/AdminPanel.jsx
// FR-01, FR-02, SEC-01, SEC-08: Administrator Account Provisioning, Role & Audit Log Management
import React, { useEffect, useMemo, useState } from "react";
import { ShieldCheck, UserPlus } from "lucide-react";
import { authApi } from "../services/platformService";
import { getFriendlyErrorMessage } from "../services/errorMessages";
import {
  Badge,
  Button,
  Card,
  DataTable,
  ErrorState,
  FormField,
  Input,
  PasswordInput,
  Select,
} from "../components/ui";

export default function AdminPanel({ currentUser = null }) {
  const [users, setUsers] = useState([]);
  const [logs, setLogs] = useState([]);
  const [error, setError] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");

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

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== "ALL" && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        String(u.name || "").toLowerCase().includes(q) ||
        String(u.email || "").toLowerCase().includes(q)
      );
    });
  }, [users, searchQuery, roleFilter]);

  const activeCount = users.filter((u) => u.active).length;
  const teacherCount = users.filter((u) => u.role === "Teacher").length;
  const studentCount = users.filter((u) => u.role === "Student").length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <ErrorState message={error} onDismiss={() => setError("")} />
      {statusMsg && <div className="alert alert-success">{statusMsg}</div>}

      <div className="grid-4">
        <Card>
          <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--text-secondary)" }}>TOTAL ACCOUNTS</div>
          <div style={{ fontSize: "1.55rem", fontWeight: 700, marginTop: 4 }}>{users.length}</div>
        </Card>
        <Card>
          <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--text-secondary)" }}>ACTIVE USERS</div>
          <div style={{ fontSize: "1.55rem", fontWeight: 700, color: "var(--green)", marginTop: 4 }}>{activeCount}</div>
        </Card>
        <Card>
          <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--text-secondary)" }}>FACULTY / STUDENTS</div>
          <div style={{ fontSize: "1.55rem", fontWeight: 700, color: "var(--primary)", marginTop: 4 }}>
            {teacherCount} / {studentCount}
          </div>
        </Card>
        <Card>
          <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--text-secondary)" }}>AUDIT EVENTS</div>
          <div style={{ fontSize: "1.55rem", fontWeight: 700, marginTop: 4 }}>{logs.length}</div>
        </Card>
      </div>

      <Card>
        <h3 style={{ margin: "0 0 12px", fontSize: "1.02rem", color: "var(--text)", display: "flex", alignItems: "center", gap: 7 }}>
          <UserPlus size={18} color="var(--primary)" /> Provision Teacher / Admin / Student Account
        </h3>
        <form
          onSubmit={handleProvision}
          style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, alignItems: "end" }}
        >
          <FormField label="Full name" htmlFor="admin-user-name" required>
            <Input
              id="admin-user-name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Enter full name (e.g. Prof. S. Rao)"
              required
            />
          </FormField>
          <FormField label="Email address" htmlFor="admin-user-email" required>
            <Input
              id="admin-user-email"
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="Enter institutional email address"
              required
            />
          </FormField>
          <FormField label="Initial password" htmlFor="admin-user-pass" required>
            <PasswordInput
              id="admin-user-pass"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              minLength={8}
              placeholder="Min 8 characters with number"
              required
            />
          </FormField>
          <FormField label="Account role" htmlFor="admin-user-role" required>
            <Select id="admin-user-role" value={newRole} onChange={(e) => setNewRole(e.target.value)}>
              <option value="Teacher">Teacher</option>
              <option value="Admin">Admin</option>
              <option value="Student">Student</option>
            </Select>
          </FormField>
          <Button type="submit">Provision User</Button>
        </form>
      </Card>

      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: "1.02rem", color: "var(--text)", display: "flex", alignItems: "center", gap: 7 }}>
            <ShieldCheck size={18} color="var(--primary)" /> Platform Accounts & Role Management
          </h3>
          <div className="row wrap" style={{ gap: 8 }}>
            <div style={{ position: "relative", minWidth: 210 }}>
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Enter user name or email"
                aria-label="Search accounts by name or email"
              />
            </div>
            <Select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              style={{ width: 135 }}
              aria-label="Filter accounts by role"
            >
              <option value="ALL">All Roles</option>
              <option value="Student">Student</option>
              <option value="Teacher">Teacher</option>
              <option value="Admin">Admin</option>
            </Select>
          </div>
        </div>

        <DataTable
          rows={filteredUsers}
          getRowKey={(u) => u.id}
          emptyTitle="No matching accounts"
          emptyDescription="Adjust your search term or role filter."
          columns={[
            { key: "name", header: "Name", render: (u) => <span style={{ fontWeight: 600 }}>{u.name}</span> },
            { key: "email", header: "Email" },
            {
              key: "role",
              header: "Role",
              render: (u) => {
                const isSelf = currentUser && u.id === currentUser.id;
                return (
                  <Select
                    style={{ width: 130, padding: "4px 8px" }}
                    value={u.role}
                    disabled={isSelf}
                    onChange={(e) => handleRoleChange(u.id, e.target.value)}
                  >
                    <option value="Student">Student</option>
                    <option value="Teacher">Teacher</option>
                    <option value="Admin">Admin</option>
                  </Select>
                );
              },
            },
            {
              key: "active",
              header: "Status",
              render: (u) => (
                <Badge tone={u.active ? "success" : "danger"}>
                  {u.active ? "Active" : "Suspended"}
                </Badge>
              ),
            },
            {
              key: "action",
              header: "Action",
              render: (u) => {
                const isSelf = currentUser && u.id === currentUser.id;
                return (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isSelf}
                    onClick={() => handleToggleActive(u)}
                  >
                    {isSelf ? "Current Admin" : u.active ? "Deactivate" : "Activate"}
                  </Button>
                );
              },
            },
          ]}
        />
      </Card>

      <Card>
        <h3 style={{ margin: "0 0 12px", fontSize: "1rem", color: "var(--text)" }}>
          Recent Governance & Audit Logs
        </h3>
        <DataTable
          rows={logs}
          getRowKey={(l) => l.id}
          emptyTitle="No audit events recorded in this session yet"
          columns={[
            {
              key: "createdAt",
              header: "Time",
              render: (l) => new Date(l.createdAt).toLocaleString(),
            },
            {
              key: "action",
              header: "Action",
              render: (l) => <Badge tone="neutral">{l.action}</Badge>,
            },
            {
              key: "actorId",
              header: "Actor",
              render: (l) => l.actorId || "anonymous",
            },
            {
              key: "targetId",
              header: "Target",
              render: (l) => l.targetId || "-",
            },
          ]}
        />
      </Card>
    </div>
  );
}
