"use client";

import { useEffect, useState } from "react";
import { Trash2, UserCheck, ShieldCheck, User, Check, X, Clock, Pencil } from "lucide-react";
import type { CredentialAccess } from "@/lib/agent/contract";
import TierBadge from "@/components/credentials/TierBadge";
import UserTierPanel from "@/components/credentials/UserTierPanel";
import { DEFAULT_TIER } from "@/components/credentials/tiers";

interface UserRecord {
  id: string;
  username: string;
  email: string | null;
  role: "admin" | "user";
  approved: boolean;
  createdAt: number;
  /** Who pays for this user's generations. See lib/credentialStore.ts. */
  access: CredentialAccess;
  hasOwnKey: boolean;
}

export function UsersTable() {
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<"user" | "admin">("user");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editUsername, setEditUsername] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const [tierEditingId, setTierEditingId] = useState<string | null>(null);

  async function load() {
    const res = await fetch("/api/admin/users");
    if (res.ok) {
      const rows = (await res.json()) as UserRecord[];
      // Tolerate a response from an older server that predates the tier column.
      setUsers(rows.map((u) => ({ ...u, access: u.access ?? DEFAULT_TIER, hasOwnKey: !!u.hasOwnKey })));
    }
    setLoading(false);
  }

  // Initial data fetch on mount — setState runs in the fetch callback, which is fine.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, []);

  async function approve(user: UserRecord) {
    await fetch(`/api/admin/users/${user.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ approved: true }),
    });
    load();
  }

  async function deny(user: UserRecord) {
    await fetch(`/api/admin/users/${user.id}`, { method: "DELETE" });
    load();
  }

  // The server refuses some changes (e.g. demoting yourself): say why.
  async function updateUser(id: string, changes: { approved?: boolean; role?: "admin" | "user" }) {
    const res = await fetch(`/api/admin/users/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(changes),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({})) as { error?: string };
      alert(data.error ?? "Could not update the account.");
    }
    load();
  }

  const toggleApproved = (user: UserRecord) => updateUser(user.id, { approved: !user.approved });
  const toggleRole = (user: UserRecord) => updateUser(user.id, { role: user.role === "admin" ? "user" : "admin" });

  async function deleteUser(id: string, username: string) {
    if (!confirm(`Delete user "${username}"? This cannot be undone.`)) return;
    await fetch(`/api/admin/users/${id}`, { method: "DELETE" });
    load();
  }

  async function createUser() {
    if (!newUsername.trim() || !newPassword.trim()) {
      setError("Username and password are required.");
      return;
    }
    setCreating(true);
    setError("");
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: newUsername.trim(), password: newPassword, role: newRole, approved: true }),
    });
    setCreating(false);
    if (res.ok) {
      setNewUsername("");
      setNewPassword("");
      setNewRole("user");
      load();
    } else {
      const data = await res.json();
      setError(data.error ?? "Failed to create user.");
    }
  }

  function startEdit(user: UserRecord) {
    setEditingId(user.id);
    setTierEditingId(null);
    setEditUsername(user.username);
    setEditPassword("");
    setEditError("");
  }

  function toggleTierEditor(user: UserRecord) {
    setEditingId(null);
    setTierEditingId((id) => (id === user.id ? null : user.id));
  }

  function cancelEdit() {
    setEditingId(null);
    setEditUsername("");
    setEditPassword("");
    setEditError("");
  }

  async function saveEdit(user: UserRecord) {
    if (!editUsername.trim()) {
      setEditError("Username cannot be empty.");
      return;
    }
    setEditSaving(true);
    setEditError("");
    const body: Record<string, string> = {};
    if (editUsername.trim() !== user.username) body.username = editUsername.trim();
    if (editPassword) body.password = editPassword;
    if (Object.keys(body).length === 0) { cancelEdit(); setEditSaving(false); return; }
    const res = await fetch(`/api/admin/users/${user.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setEditSaving(false);
    if (res.ok) {
      cancelEdit();
      load();
    } else {
      const data = await res.json();
      setEditError(data.error ?? "Failed to save changes.");
    }
  }

  if (loading) {
    return <div className="text-text-secondary/75 text-sm">Loading...</div>;
  }

  const pending = users.filter((u) => !u.approved);
  const active = users.filter((u) => u.approved);

  return (
    <div className="flex flex-col gap-8">

      {/* Pending approvals */}
      {pending.length > 0 && (
        <div className="rounded-2xl border border-amber-500/25 bg-amber-500/5 overflow-hidden">
          <div className="flex items-center gap-2.5 px-4 sm:px-6 py-4 border-b border-amber-500/15">
            <Clock size={14} className="text-amber-400" />
            <h2 className="text-sm font-semibold text-amber-300 uppercase tracking-wider">
              Pending Approval ({pending.length})
            </h2>
          </div>
          <div className="divide-y divide-amber-500/10">
            {pending.map((user) => (
              <div key={user.id} className="flex items-center justify-between px-4 sm:px-6 py-3 sm:py-4 gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 shrink-0 rounded-md bg-amber-500/15 border border-amber-500/20 flex items-center justify-center text-sm font-semibold text-amber-300">
                    {user.username[0].toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-text-primary truncate">{user.username}</p>
                    <p className="text-xs text-text-secondary/75 mt-0.5">
                      Requested {new Date(user.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => approve(user)}
                    aria-label={`Approve ${user.username}`}
                    className="flex min-h-10 items-center gap-1.5 rounded-xl bg-accent/15 border border-accent/25 px-3 sm:px-4 py-1.5 text-sm font-medium text-accent hover:bg-accent/25 transition-colors"
                  >
                    <Check size={13} />
                    <span className="hidden sm:inline">Approve</span>
                  </button>
                  <button
                    onClick={() => deny(user)}
                    aria-label={`Deny ${user.username}`}
                    className="flex min-h-10 items-center gap-1.5 rounded-xl bg-red-500/10 border border-red-500/20 px-3 sm:px-4 py-1.5 text-sm font-medium text-red-400 hover:bg-red-500/20 transition-colors"
                  >
                    <X size={13} />
                    <span className="hidden sm:inline">Deny</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Create account */}
      <div className="rounded-2xl bg-[var(--chrome-surface)] border border-[var(--chrome-border)] p-6">
        <h2 className="text-sm font-semibold text-text-secondary uppercase tracking-wider mb-4">Create Account</h2>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              aria-label="Username"
              placeholder="Username"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              className="flex-1 rounded-xl bg-[var(--chrome-surface)] border border-[var(--chrome-border)] px-4 py-2.5 text-text-primary placeholder:text-text-secondary/75 focus:outline-none focus:border-accent/50 text-sm"
            />
            <input
              type="password"
              aria-label="Password"
              placeholder="Password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="flex-1 rounded-xl bg-[var(--chrome-surface)] border border-[var(--chrome-border)] px-4 py-2.5 text-text-primary placeholder:text-text-secondary/75 focus:outline-none focus:border-accent/50 text-sm"
            />
            <select
              value={newRole}
              aria-label="Role"
              onChange={(e) => setNewRole(e.target.value as "user" | "admin")}
              className="rounded-xl bg-[var(--chrome-surface)] border border-[var(--chrome-border)] px-4 py-2.5 text-text-primary focus:outline-none focus:border-accent/50 text-sm"
            >
              <option value="user">User</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
          <button
            onClick={createUser}
            disabled={creating}
            className="self-start rounded-xl bg-accent hover:bg-accent-hover text-black font-semibold px-5 py-2.5 text-sm transition-colors disabled:opacity-50 max-sm:min-h-11"
          >
            {creating ? "Creating..." : "Create Account"}
          </button>
        </div>
      </div>

      {/* Active accounts */}
      <div className="rounded-2xl bg-[var(--chrome-surface)] border border-[var(--chrome-border)] overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-[var(--chrome-border)]">
          <h2 className="text-sm font-semibold text-text-secondary uppercase tracking-wider">
            Active Accounts ({active.length})
          </h2>
        </div>
        {active.length === 0 ? (
          <div className="px-6 py-8 text-center text-text-secondary/75 text-sm">No active accounts yet.</div>
        ) : (
          <div className="divide-y divide-[var(--border)]">
            {active.map((user) => (
              <div key={user.id} className="flex flex-col">
                {/* On a phone the account details take the first line and the actions
                    wrap to a second one, so 40px buttons never squeeze the name. */}
                <div className="flex flex-wrap items-center justify-between px-4 sm:px-6 py-3 sm:py-4 gap-x-3 gap-y-2">
                  <div className="flex items-center gap-3 min-w-0 max-sm:basis-full">
                    <div className="w-8 h-8 shrink-0 rounded-md bg-[var(--chrome-surface-hover)] flex items-center justify-center text-xs font-semibold text-text-secondary">
                      {user.username[0].toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-text-primary truncate">{user.username}</p>
                      {/* Who pays for this account's generations, visible in the row
                          rather than behind a menu — and the control that changes it. */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
                        <span className="text-xs text-text-secondary/75">
                          {new Date(user.createdAt).toLocaleDateString()}
                        </span>
                        <TierBadge
                          access={user.access}
                          hasOwnKey={user.hasOwnKey}
                          compact
                          active={tierEditingId === user.id}
                          onClick={() => toggleTierEditor(user)}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5 sm:gap-2 max-sm:w-full max-sm:justify-between">
                    <span className={`text-xs px-2 py-0.5 rounded-md font-medium ${
                      user.role === "admin"
                        ? "bg-accent/15 text-accent"
                        : "bg-[var(--chrome-surface-hover)] text-text-secondary/80"
                    }`}>
                      {user.role}
                    </span>
                    <div className="flex items-center gap-0.5 sm:gap-2">
                      <button
                        onClick={() => editingId === user.id ? cancelEdit() : startEdit(user)}
                        title="Edit username or password"
                        aria-label={`Edit ${user.username}`}
                        className={`flex h-8 w-8 max-sm:h-10 max-sm:w-10 items-center justify-center rounded-lg transition-colors ${editingId === user.id ? "bg-accent/15 text-accent" : "hover:bg-[var(--chrome-surface-hover)] text-text-secondary/75 hover:text-text-primary"}`}
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        onClick={() => toggleApproved(user)}
                        title="Deactivate account"
                        aria-label={`Deactivate ${user.username}`}
                        className="flex h-8 w-8 max-sm:h-10 max-sm:w-10 items-center justify-center rounded-lg hover:bg-[var(--chrome-surface-hover)] text-text-secondary/80 hover:text-amber-400 transition-colors"
                      >
                        <UserCheck size={14} />
                      </button>
                      <button
                        onClick={() => toggleRole(user)}
                        title={user.role === "admin" ? "Demote to user" : "Promote to admin"}
                        aria-label={user.role === "admin" ? `Demote ${user.username} to user` : `Promote ${user.username} to admin`}
                        className="flex h-8 w-8 max-sm:h-10 max-sm:w-10 items-center justify-center rounded-lg hover:bg-[var(--chrome-surface-hover)] text-text-secondary/80 hover:text-text-primary transition-colors"
                      >
                        {user.role === "admin" ? <User size={14} /> : <ShieldCheck size={14} />}
                      </button>
                      <button
                        onClick={() => deleteUser(user.id, user.username)}
                        title="Delete user"
                        aria-label={`Delete ${user.username}`}
                        className="flex h-8 w-8 max-sm:h-10 max-sm:w-10 items-center justify-center rounded-lg hover:bg-red-500/20 text-text-secondary/80 hover:text-red-400 transition-colors"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
                {tierEditingId === user.id && (
                  <UserTierPanel
                    userId={user.id}
                    username={user.username}
                    access={user.access}
                    hasOwnKey={user.hasOwnKey}
                    onSaved={() => { setTierEditingId(null); load(); }}
                    onCancel={() => setTierEditingId(null)}
                  />
                )}
                {editingId === user.id && (
                  <div className="px-4 sm:px-6 pb-4 flex flex-col gap-3 border-t border-[var(--chrome-border)] pt-4">
                    <div className="flex flex-col sm:flex-row gap-3">
                      <input
                        type="text"
                        aria-label="Username"
                        placeholder="Username"
                        value={editUsername}
                        onChange={(e) => setEditUsername(e.target.value)}
                        className="flex-1 rounded-xl bg-[var(--chrome-surface)] border border-[var(--chrome-border)] px-4 py-2.5 text-text-primary placeholder:text-text-secondary/75 focus:outline-none focus:border-accent/50 text-sm"
                      />
                      <input
                        type="password"
                        aria-label="New password"
                        placeholder="New password (leave blank to keep)"
                        value={editPassword}
                        onChange={(e) => setEditPassword(e.target.value)}
                        className="flex-1 rounded-xl bg-[var(--chrome-surface)] border border-[var(--chrome-border)] px-4 py-2.5 text-text-primary placeholder:text-text-secondary/75 focus:outline-none focus:border-accent/50 text-sm"
                      />
                    </div>
                    {editError && <p role="alert" className="text-sm text-red-400">{editError}</p>}
                    <div className="flex gap-2">
                      <button
                        onClick={() => saveEdit(user)}
                        disabled={editSaving}
                        className="rounded-xl bg-accent hover:bg-accent-hover text-black font-semibold px-4 py-2 text-sm transition-colors disabled:opacity-50"
                      >
                        {editSaving ? "Saving..." : "Save"}
                      </button>
                      <button
                        onClick={cancelEdit}
                        className="rounded-xl bg-[var(--chrome-surface-hover)] px-4 py-2 text-sm font-medium text-text-secondary hover:text-text-primary transition-colors"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

    </div>
  );
}
