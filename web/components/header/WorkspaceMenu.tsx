"use client";

import { motion, AnimatePresence } from "framer-motion";
import { ChevronDown, Plus, Check, Layers, X, Trash2, Pencil } from "lucide-react";
import { useState, useRef } from "react";
import { createPortal } from "react-dom";
import { useApp } from "@/contexts/AppContext";
import { useDismissable } from "@/lib/hooks/useDismissable";
import { useModalBehavior } from "@/lib/hooks/useModalBehavior";
import { randomUUID } from "@/lib/uuid";
import ErrorToasts from "../ErrorToasts";
import type { Workspace } from "@/lib/types";

// Centered dialog used by the create, rename and delete prompts below. Mounted
// only while open, so the shared modal behaviour (Escape, focus, Tab) applies
// for exactly as long as the dialog is on screen.
function ModalShell({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  const dialogRef = useModalBehavior({ onClose });
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[500] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        initial={{ scale: 0.95, opacity: 0, y: 8 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.95, opacity: 0, y: 8 }}
        transition={{ type: "spring", damping: 25, stiffness: 300 }}
        className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-surface-elevated shadow-2xl p-6 outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </motion.div>
    </motion.div>
  );
}

const nameInput =
  "w-full rounded-xl border border-[var(--border)] bg-[var(--border)] px-4 py-2.5 text-sm text-text-primary placeholder:text-text-secondary/75 outline-none focus:border-accent/60 transition-colors";
const cancelButton =
  "flex-1 rounded-xl border border-[var(--border)] bg-[var(--border)] py-2 text-sm text-text-secondary hover:text-text-primary transition-colors max-sm:min-h-11";
const rowAction =
  "flex h-8 w-8 max-sm:h-10 max-sm:w-10 items-center justify-center rounded-md text-text-primary transition-opacity opacity-0 group-hover:opacity-60 group-focus-within:opacity-60 focus-visible:opacity-100 hover:!opacity-100 max-sm:opacity-70";

// Workspace switcher dropdown plus the create/rename/delete modals and the
// info toasts they raise. Only rendered in private mode.
export default function WorkspaceMenu() {
  const { state, dispatch } = useApp();
  const [open, setOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const dropdownRef = useRef<HTMLDivElement>(null);

  const currentWorkspace = state.workspaces.find((ws) => ws.id === state.currentWorkspaceId);

  useDismissable(dropdownRef, open, () => setOpen(false));

  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string; count: number; more?: boolean } | null>(null);
  const [renameTarget, setRenameTarget] = useState<{ id: string; name: string } | null>(null);
  const [renameName, setRenameName] = useState("");
  const [infoToasts, setInfoToasts] = useState<{ id: string; message: string }[]>([]);

  const handleDeleteClick = async (ws: Workspace) => {
    setOpen(false);
    // Count images via API instead of IndexedDB
    try {
      // One page is at most 100, so hasMore says the count is only a floor.
      const res = await fetch(`/api/images?workspaceId=${ws.id}&limit=100`);
      const data = res.ok ? await res.json() : { items: [] };
      setDeleteTarget({ id: ws.id, name: ws.name, count: (data.items ?? []).length, more: !!data.hasMore });
    } catch {
      setDeleteTarget({ id: ws.id, name: ws.name, count: 0 });
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    dispatch({ type: "DELETE_WORKSPACE", payload: deleteTarget.id });
    setDeleteTarget(null);
    try {
      const res = await fetch(`/api/workspaces/${deleteTarget.id}`, { method: "DELETE" });
      if (res.ok) {
        const data = await res.json() as { success: boolean; movedToMain?: number };
        if (data.movedToMain && data.movedToMain > 0) {
          const toastId = randomUUID();
          const n = data.movedToMain;
          const message = `Workspace deleted. ${n} ${n === 1 ? "image" : "images"} moved to your main workspace.`;
          setInfoToasts((prev) => [...prev, { id: toastId, message }]);
          setTimeout(() => setInfoToasts((prev) => prev.filter((t) => t.id !== toastId)), 6000);
        }
      }
    } catch { /* network error — deletion already dispatched to local state */ }
  };

  const handleRenameClick = (ws: Workspace) => {
    setOpen(false);
    setRenameName(ws.name);
    setRenameTarget({ id: ws.id, name: ws.name });
  };

  const closeRename = () => { setRenameTarget(null); setRenameName(""); };

  const handleRenameConfirm = async () => {
    if (!renameTarget || !renameName.trim()) return;
    dispatch({ type: "RENAME_WORKSPACE", payload: { id: renameTarget.id, name: renameName.trim() } });
    fetch(`/api/workspaces/${renameTarget.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: renameName.trim() }),
    }).catch(() => {});
    setRenameTarget(null);
    setRenameName("");
  };

  const openModal = () => { setOpen(false); setModalOpen(true); };
  const closeModal = () => { setModalOpen(false); setNewName(""); };

  const handleCreate = async () => {
    const name = newName.trim();
    if (!name) return;
    closeModal();
    // Let the server own the ID so what the client stores is guaranteed to match the DB.
    const res = await fetch("/api/workspaces", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    }).catch(() => null);
    if (!res?.ok) return;
    const ws: Workspace = await res.json();
    dispatch({ type: "CREATE_WORKSPACE", payload: ws });
  };

  return (
    <>
    <div className="relative ml-0.5 sm:ml-2" ref={dropdownRef}>
      <button
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`Workspace: ${currentWorkspace?.name ?? "Main"}`}
        className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-text-primary hover:bg-[var(--border)] transition-colors max-sm:min-h-10 max-sm:px-2"
        suppressHydrationWarning
      >
        <span className="max-w-[7rem] truncate">{currentWorkspace?.name ?? "Main"}</span>
        <ChevronDown size={13} className="shrink-0 text-text-secondary" />
      </button>

      {open && (
        <div className="absolute top-full mt-1 left-0 z-50 min-w-[180px] max-w-[calc(100vw-2rem)] rounded-xl border border-[var(--border)] bg-surface-elevated shadow-xl py-1">
          {state.workspaces.map((ws) => (
            <div
              key={ws.id}
              className="group flex items-center hover:bg-[var(--border)] focus-within:bg-[var(--border)] transition-colors"
            >
              <button
                onClick={() => { dispatch({ type: "SWITCH_WORKSPACE", payload: ws.id }); setOpen(false); }}
                aria-current={ws.id === state.currentWorkspaceId ? "true" : undefined}
                className={`flex-1 min-w-0 truncate px-3 py-2 max-sm:py-3 text-left text-sm ${ws.id === state.currentWorkspaceId ? "text-accent" : "text-text-primary"}`}
              >
                {ws.name}
              </button>
              <div className="flex items-center gap-0.5 shrink-0 pr-2">
                {ws.id !== "main" && (
                  <button
                    onClick={() => handleRenameClick(ws)}
                    className={rowAction}
                    title="Rename workspace"
                    aria-label={`Rename ${ws.name}`}
                  >
                    <Pencil size={12} />
                  </button>
                )}
                {ws.id !== "main" && (
                  <button
                    onClick={() => handleDeleteClick(ws)}
                    className={rowAction}
                    title="Delete workspace"
                    aria-label={`Delete ${ws.name}`}
                  >
                    <X size={13} />
                  </button>
                )}
                {ws.id === state.currentWorkspaceId && <Check size={13} className="mx-1 text-accent" aria-hidden />}
              </div>
            </div>
          ))}

          <div className="border-t border-[var(--border)] mt-1 pt-1">
            <button
              onClick={openModal}
              className="w-full flex items-center gap-2 px-3 py-2 max-sm:py-3 text-sm text-text-secondary hover:text-text-primary hover:bg-[var(--border)] transition-colors"
            >
              <Plus size={13} />
              New workspace
            </button>
          </div>
        </div>
      )}
    </div>

    {/* Info toasts (e.g. workspace deletion moved images to main) */}
    {typeof document !== "undefined" && infoToasts.length > 0 && createPortal(
      <ErrorToasts
        tone="info"
        toasts={infoToasts}
        onDismiss={(id) => setInfoToasts((prev) => prev.filter((t) => t.id !== id))}
      />,
      document.body
    )}

    {/* Delete workspace confirmation modal */}
    {typeof document !== "undefined" && createPortal(
      <AnimatePresence>
        {deleteTarget && (
          <ModalShell label={`Delete ${deleteTarget.name}`} onClose={() => setDeleteTarget(null)}>
            <div className="flex items-center gap-3 mb-1">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-500/10">
                <Trash2 size={16} className="text-red-400" />
              </div>
              <h2 className="text-base font-semibold text-text-primary">Delete &ldquo;{deleteTarget.name}&rdquo;?</h2>
            </div>

            <p className="text-xs text-text-secondary/80 leading-relaxed mb-5 ml-12">
              This will permanently delete the workspace and{" "}
              <span className="text-text-secondary font-medium">
                {deleteTarget.count === 0
                  ? "all its contents"
                  : deleteTarget.count === 1
                  ? "1 generated image"
                  : `${deleteTarget.more ? "more than " : ""}${deleteTarget.count} generated images`}
              </span>
              . This cannot be undone.
            </p>

            <div className="flex gap-2">
              <button onClick={() => setDeleteTarget(null)} className={cancelButton}>
                Cancel
              </button>
              <button
                onClick={handleDeleteConfirm}
                className="flex-1 rounded-xl bg-red-500 py-2 text-sm font-semibold text-white hover:bg-red-600 transition-colors max-sm:min-h-11"
              >
                Delete
              </button>
            </div>
          </ModalShell>
        )}
      </AnimatePresence>,
      document.body
    )}

    {/* Rename workspace modal */}
    {typeof document !== "undefined" && createPortal(
      <AnimatePresence>
        {renameTarget && (
          <ModalShell label="Rename workspace" onClose={closeRename}>
            <div className="flex items-center gap-3 mb-1">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/10">
                <Pencil size={16} className="text-accent" />
              </div>
              <h2 className="text-base font-semibold text-text-primary">Rename Workspace</h2>
            </div>

            <p className="text-xs text-text-secondary/80 leading-relaxed mb-5 ml-12">
              Give &ldquo;{renameTarget.name}&rdquo; a new name.
            </p>

            <input
              autoFocus
              aria-label="Workspace name"
              className={nameInput}
              placeholder="Workspace name..."
              value={renameName}
              onChange={(e) => setRenameName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleRenameConfirm();
              }}
            />

            <div className="flex gap-2 mt-3">
              <button onClick={closeRename} className={cancelButton}>
                Cancel
              </button>
              <button
                onClick={handleRenameConfirm}
                disabled={!renameName.trim() || renameName.trim() === renameTarget.name}
                className="flex-1 rounded-xl bg-accent py-2 text-sm font-semibold text-black transition-opacity disabled:opacity-40 hover:opacity-90 max-sm:min-h-11"
              >
                Rename
              </button>
            </div>
          </ModalShell>
        )}
      </AnimatePresence>,
      document.body
    )}

    {/* New workspace modal */}
    {typeof document !== "undefined" && createPortal(
      <AnimatePresence>
        {modalOpen && (
          <ModalShell label="New workspace" onClose={closeModal}>
            <div className="flex items-center gap-3 mb-1">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/10">
                <Layers size={16} className="text-accent" />
              </div>
              <h2 className="text-base font-semibold text-text-primary">New Workspace</h2>
            </div>

            <p className="text-xs text-text-secondary/80 leading-relaxed mb-5 ml-12">
              Workspaces keep your generations separate. Use them to organise projects, clients, or creative directions.
            </p>

            <input
              autoFocus
              aria-label="Workspace name"
              className={nameInput}
              placeholder="e.g. Brand Assets, Concepts..."
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleCreate();
              }}
            />

            <div className="flex gap-2 mt-3">
              <button onClick={closeModal} className={cancelButton}>
                Cancel
              </button>
              <button
                onClick={handleCreate}
                disabled={!newName.trim()}
                className="flex-1 rounded-xl bg-accent py-2 text-sm font-semibold text-black transition-opacity disabled:opacity-40 hover:opacity-90 max-sm:min-h-11"
              >
                Create
              </button>
            </div>
          </ModalShell>
        )}
      </AnimatePresence>,
      document.body
    )}
    </>
  );
}
