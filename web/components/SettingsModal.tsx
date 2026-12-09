"use client";

import { useState, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, ChevronDown, Download, Upload, Check, Sun, Moon, Monitor } from "lucide-react";
import { useSession } from "next-auth/react";
import { useApp } from "@/contexts/AppContext";
import { useModalBehavior } from "@/lib/hooks/useModalBehavior";
import CredentialAccessCard from "./credentials/CredentialAccessCard";
import AgentAccessCard from "./agent/AgentAccessCard";
import AgentSetupFlow from "./agent/AgentSetupFlow";
import GalleryOriginFilter from "./agent/GalleryOriginFilter";
// Legacy export/import from IndexedDB removed — images now stored server-side.

// One labelled on/off row. The switch itself stays compact; the invisible
// ::after widens the touch area to a comfortable size.
function ToggleRow({ label, hint, checked, onToggle }: { label: string; hint: string; checked: boolean; onToggle: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <p className="text-sm text-text-primary">{label}</p>
        <p className="text-xs text-text-secondary/75 mt-0.5">{hint}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={onToggle}
        className={`relative h-6 w-11 shrink-0 rounded-md transition-colors after:absolute after:-inset-2 after:content-[''] ${checked ? "bg-accent" : "bg-[var(--chrome-border-strong)]"}`}
      >
        <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-sm bg-white shadow transition-transform ${checked ? "translate-x-5" : "translate-x-0"}`} />
      </button>
    </div>
  );
}

export default function SettingsModal() {
  const { state, dispatch } = useApp();
  const { data: session } = useSession();
  const isAdmin = (session?.user as { role?: string } | undefined)?.role === "admin";
  const keyConfigured = state.mediaKeyConfigured === true;
  const [devTools, setDevTools] = useState(() =>
    typeof window !== "undefined" && localStorage.getItem("erudaEnabled") === "true"
  );
  const [devOverlay, setDevOverlay] = useState(() =>
    typeof window !== "undefined" && localStorage.getItem("devOverlay") === "true"
  );
  const [showElapsedTime, setShowElapsedTime] = useState(() =>
    typeof window !== "undefined" && localStorage.getItem("showElapsedTime") === "true"
  );
  const [reloadPending, setReloadPending] = useState(false);
  const [agentFlowOpen, setAgentFlowOpen] = useState(false);
  const [devOpen, setDevOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [importStatus, setImportStatus] = useState<null | "importing" | "done" | "error">(null);
  const [importResult, setImportResult] = useState<{ imported: number; skipped: number; layersDropped: number } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [imageImportStatus, setImageImportStatus] = useState<null | "importing" | "done" | "error">(null);
  const [imageImportResult, setImageImportResult] = useState<{ imported: number; failed: number } | null>(null);
  const [imageImportError, setImageImportError] = useState<string | null>(null);
  const imageImportRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const dialogRef = useModalBehavior({
    active: state.settingsOpen,
    onClose: () => dispatch({ type: "TOGGLE_SETTINGS" }),
  });

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await fetch("/api/export");
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "homefield-export.zip";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // silently fail
    } finally {
      setExporting(false);
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImportStatus("importing");
    setImportResult(null);
    setImportError(null);
    try {
      const res = await fetch("/api/import", {
        method: "POST",
        body: file,
        headers: { "Content-Type": "application/zip" },
      });
      const data = await res.json().catch(() => ({})) as { imported?: number; skipped?: number; layersDropped?: number; error?: string };
      if (!res.ok) {
        setImportError(data.error ?? "Import failed");
        setImportStatus("error");
        setTimeout(() => { setImportStatus(null); setImportError(null); }, 5000);
        return;
      }
      setImportResult({ imported: data.imported ?? 0, skipped: data.skipped ?? 0, layersDropped: data.layersDropped ?? 0 });
      setImportStatus("done");
      setTimeout(() => window.location.reload(), 2000);
    } catch {
      setImportError("Could not reach the server. Check your connection.");
      setImportStatus("error");
      setTimeout(() => { setImportStatus(null); setImportError(null); }, 5000);
    }
  };

  const handleImageImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (!files.length) return;
    setImageImportStatus("importing");
    setImageImportResult(null);
    setImageImportError(null);
    try {
      const formData = new FormData();
      formData.append("workspaceId", state.currentWorkspaceId);
      for (const file of files) formData.append("images", file);
      const res = await fetch("/api/import-images", { method: "POST", body: formData });
      const data = await res.json().catch(() => ({})) as { imported?: number; failed?: number; error?: string };
      if (!res.ok) {
        setImageImportError(data.error ?? "Import failed");
        setImageImportStatus("error");
        setTimeout(() => { setImageImportStatus(null); setImageImportError(null); }, 5000);
        return;
      }
      setImageImportResult({ imported: data.imported ?? 0, failed: data.failed ?? 0 });
      setImageImportStatus("done");
      setTimeout(() => window.location.reload(), 2000);
    } catch {
      setImageImportError("Could not reach the server.");
      setImageImportStatus("error");
      setTimeout(() => { setImageImportStatus(null); setImageImportError(null); }, 5000);
    }
  };

  if (!state.settingsOpen) return null;

  const currentWorkspaceName = state.workspaces.find((w) => w.id === state.currentWorkspaceId)?.name ?? "Main";

  const handleDevToolsToggle = () => {
    const next = !devTools;
    setDevTools(next);
    localStorage.setItem("erudaEnabled", next ? "true" : "false");
    setReloadPending(true);
  };

  const handleDevOverlayToggle = () => {
    const next = !devOverlay;
    setDevOverlay(next);
    localStorage.setItem("devOverlay", next ? "true" : "false");
    setReloadPending(true);
  };

  const handleElapsedTimeToggle = () => {
    const next = !showElapsedTime;
    setShowElapsedTime(next);
    localStorage.setItem("showElapsedTime", next ? "true" : "false");
  };

  return (
    <AnimatePresence>
      <motion.div
        key="settings-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        onClick={() => dispatch({ type: "TOGGLE_SETTINGS" })}
        className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      >
        <motion.div
          key="settings-content"
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label="Settings"
          tabIndex={-1}
          initial={{ opacity: 0, scale: 0.96, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          transition={{ type: "spring", damping: 25, stiffness: 300 }}
          onClick={(e) => e.stopPropagation()}
          className="glass-heavy w-full max-w-md rounded-2xl p-6 overflow-y-auto max-h-[90dvh] outline-none"
        >
          {/* Header */}
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-lg font-semibold text-text-primary">Settings</h2>
            <button
              onClick={() => dispatch({ type: "TOGGLE_SETTINGS" })}
              aria-label="Close settings"
              className="tap-target flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:text-text-primary hover:bg-[var(--border)]"
            >
              <X size={16} />
            </button>
          </div>

          <div className="space-y-5">
            {/* Theme */}
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-text-secondary/75 mb-3">Appearance</p>
              <div className="flex gap-2 rounded-xl bg-white/[0.03] p-3 border border-[var(--border)]">
                <button
                  onClick={() => dispatch({ type: "SET_THEME", payload: "dark" })}
                  aria-pressed={state.theme === "dark"}
                  className={`flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-medium transition-colors max-sm:min-h-11 ${
                    state.theme === "dark"
                      ? "bg-accent/20 text-accent border border-accent/30"
                      : "bg-[var(--border)] text-text-secondary hover:text-text-primary border border-transparent"
                  }`}
                >
                  <Moon size={14} />
                  Dark
                </button>
                <button
                  onClick={() => dispatch({ type: "SET_THEME", payload: "light" })}
                  aria-pressed={state.theme === "light"}
                  className={`flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-medium transition-colors max-sm:min-h-11 ${
                    state.theme === "light"
                      ? "bg-accent/20 text-accent border border-accent/30"
                      : "bg-[var(--border)] text-text-secondary hover:text-text-primary border border-transparent"
                  }`}
                >
                  <Sun size={14} />
                  Light
                </button>
                <button
                  onClick={() => dispatch({ type: "SET_THEME", payload: "system" })}
                  aria-pressed={state.theme === "system"}
                  className={`flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-medium transition-colors max-sm:min-h-11 ${
                    state.theme === "system"
                      ? "bg-accent/20 text-accent border border-accent/30"
                      : "bg-[var(--border)] text-text-secondary hover:text-text-primary border border-transparent"
                  }`}
                >
                  <Monitor size={14} />
                  System
                </button>
              </div>
            </div>

            <div className="border-t border-[var(--border)]" />

            {/* Generation credentials — everyone sees where their generations
                are billed; what the card offers depends on their tier. */}
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-text-secondary/75 mb-3">Generation key</p>
              <CredentialAccessCard
                isAdmin={isAdmin}
                keyConfigured={keyConfigured}
                onManage={() => {
                  dispatch({ type: "TOGGLE_SETTINGS" });
                  dispatch({ type: "OPEN_CREDENTIAL_MODAL" });
                }}
              />
            </div>

            <div className="border-t border-[var(--border)]" />

            {/* Agent access */}
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-text-secondary/75 mb-3">Agent access</p>
              <AgentAccessCard onOpen={() => setAgentFlowOpen(true)} />
              <GalleryOriginFilter />
            </div>

            <div className="border-t border-[var(--border)]" />

            {/* Data */}
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-text-secondary/75 mb-3">Data</p>

              {/* Backup export / import */}
              <div className="flex gap-2 rounded-xl bg-white/[0.03] p-3 border border-[var(--border)]">
                <button
                  onClick={handleExport}
                  disabled={exporting}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--border)] py-2.5 text-sm text-text-secondary hover:text-text-primary transition-colors disabled:opacity-40 max-sm:min-h-11"
                >
                  <Download size={14} />
                  {exporting ? "Exporting..." : "Export Backup"}
                </button>
                <button
                  onClick={() => importRef.current?.click()}
                  disabled={importStatus === "importing"}
                  className={`flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-sm transition-colors max-sm:min-h-11 ${
                    importStatus === "done"
                      ? "bg-accent/20 text-accent"
                      : importStatus === "error"
                      ? "bg-red-500/20 text-red-400"
                      : "bg-[var(--border)] text-text-secondary hover:text-text-primary"
                  } disabled:opacity-40`}
                >
                  {importStatus === "done" ? <Check size={14} /> : <Upload size={14} />}
                  {importStatus === "importing"
                    ? "Importing..."
                    : importStatus === "done"
                    ? importResult
                      ? `Imported ${importResult.imported} image${importResult.imported !== 1 ? "s" : ""}`
                      : "Done"
                    : importStatus === "error"
                    ? "Failed"
                    : "Import Backup"}
                </button>
                <input ref={importRef} type="file" accept=".zip" className="hidden" onChange={handleImport} />
              </div>
              {importStatus === "error" && importError && (
                <p className="text-xs text-red-400 mt-2">{importError}</p>
              )}
              {importStatus === "done" && importResult && importResult.skipped > 0 && (
                <p className="text-xs text-text-secondary/75 mt-2">{importResult.skipped} image{importResult.skipped !== 1 ? "s" : ""} could not be imported.</p>
              )}
              {importStatus === "done" && importResult && importResult.layersDropped > 0 && (
                <p className="text-xs text-text-secondary/75 mt-2">{importResult.layersDropped} layer split{importResult.layersDropped !== 1 ? "s were" : " was"} restored as {importResult.layersDropped !== 1 ? "plain pictures" : "a plain picture"}: the layer files were missing from the backup.</p>
              )}
              {!importStatus && <p className="text-xs text-text-secondary/75 mt-2">Export your full library as a ZIP and restore it on any instance. Max 1 GB.</p>}

              {/* Image import */}
              <div className="mt-3">
                <button
                  onClick={() => imageImportRef.current?.click()}
                  disabled={imageImportStatus === "importing"}
                  className={`w-full flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm transition-colors max-sm:min-h-11 ${
                    imageImportStatus === "done"
                      ? "bg-accent/20 text-accent"
                      : imageImportStatus === "error"
                      ? "bg-red-500/20 text-red-400"
                      : "bg-[var(--border)] text-text-secondary hover:text-text-primary"
                  } disabled:opacity-40`}
                >
                  {imageImportStatus === "done" ? <Check size={14} /> : <Upload size={14} />}
                  {imageImportStatus === "importing"
                    ? "Importing..."
                    : imageImportStatus === "done"
                    ? imageImportResult
                      ? `Imported ${imageImportResult.imported} image${imageImportResult.imported !== 1 ? "s" : ""}`
                      : "Done"
                    : imageImportStatus === "error"
                    ? "Failed"
                    : `Import Images → ${currentWorkspaceName}`}
                </button>
                <input ref={imageImportRef} type="file" accept="image/*" multiple className="hidden" onChange={handleImageImport} />
              </div>
              {imageImportStatus === "error" && imageImportError && (
                <p className="text-xs text-red-400 mt-2">{imageImportError}</p>
              )}
              {imageImportStatus === "done" && imageImportResult && imageImportResult.failed > 0 && (
                <p className="text-xs text-text-secondary/75 mt-2">{imageImportResult.failed} image{imageImportResult.failed !== 1 ? "s" : ""} could not be imported.</p>
              )}
              {!imageImportStatus && (
                <p className="text-xs text-text-secondary/75 mt-2">Import JPG, PNG, or WebP files directly into your current workspace.</p>
              )}
            </div>

            <div className="border-t border-[var(--border)]" />

            {/* Developer */}
            <div>
              <button
                onClick={() => setDevOpen((v) => !v)}
                aria-expanded={devOpen}
                className="flex w-full items-center justify-between max-sm:min-h-10"
              >
                <p className="text-xs font-medium uppercase tracking-wider text-text-secondary/75">Developer</p>
                <ChevronDown
                  size={13}
                  className="text-text-secondary/75 transition-transform duration-200"
                  style={{ transform: devOpen ? "rotate(180deg)" : "rotate(0deg)" }}
                />
              </button>

              <AnimatePresence>
                {devOpen && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden"
                  >
                    <div className="pt-3 space-y-3">
                      <ToggleRow label="Console tools" hint="Mobile browser DevTools (Eruda)" checked={devTools} onToggle={handleDevToolsToggle} />
                      <ToggleRow label="React dev overlay" hint="Error and warning badge" checked={devOverlay} onToggle={handleDevOverlayToggle} />
                      <ToggleRow label="Elapsed time on cards" hint="Show live timer on generation cards" checked={showElapsedTime} onToggle={handleElapsedTimeToggle} />
                      {reloadPending && (
                        <p className="text-xs text-text-secondary/75">Reload the page to apply changes</p>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Footer */}
          <div className="mt-6 flex justify-end">
            <button
              onClick={() => {
                dispatch({ type: "TOGGLE_SETTINGS" });
                if (reloadPending) window.location.reload();
              }}
              className="rounded-xl bg-accent px-5 py-2 text-sm font-semibold text-black transition-colors hover:bg-accent-hover max-sm:min-h-11"
            >
              {reloadPending ? "Save & Reload" : "Close"}
            </button>
          </div>
        </motion.div>
      </motion.div>

      {/* The setup flow needs more room than this modal has, so it covers it. */}
      {agentFlowOpen && (
        <AgentSetupFlow key="agent-setup-flow" onClose={() => setAgentFlowOpen(false)} />
      )}
    </AnimatePresence>
  );
}
