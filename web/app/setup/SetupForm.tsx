"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ChevronDown, Upload } from "lucide-react";

export function SetupForm() {
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [googleKey, setGoogleKey] = useState("");
  const [keyOpen, setKeyOpen] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  function handleKeyFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setGoogleKey(typeof reader.result === "string" ? reader.result : "");
      setKeyOpen(true);
    };
    reader.readAsText(file);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), email: email.trim(), password, confirmPassword: confirm, googleKey: googleKey.trim() }),
      });
      const data = await res.json();
      if (res.ok) {
        setDone(true);
      } else if (res.status === 403) {
        setError("Setup has already been completed.");
        setTimeout(() => router.push("/login"), 2000);
      } else {
        setError(data.error ?? "Something went wrong.");
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <div className="flex flex-col items-center gap-4 py-4 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent/10 border border-accent/20">
          <CheckCircle2 size={28} className="text-accent" />
        </div>
        <div>
          <p className="text-text-primary font-semibold">Admin account created</p>
          <p className="text-text-secondary text-sm mt-1 leading-relaxed max-w-[240px]">
            Your account is ready. Sign in to get started.
          </p>
        </div>
        <button
          onClick={() => router.push("/login")}
          className="mt-2 w-full rounded-xl bg-accent hover:bg-accent-hover text-black font-semibold py-3 transition-colors"
        >
          Go to sign in
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label className="text-sm text-text-secondary font-medium" htmlFor="setup-username">Username</label>
        <input
          id="setup-username"
          type="text"
          autoComplete="username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          required
          className="w-full rounded-xl bg-[var(--chrome-surface)] border border-[var(--chrome-border)] px-4 py-3 text-text-primary placeholder:text-text-secondary/70 focus:outline-none focus:border-accent/50 focus:ring-1 focus:ring-accent/30 transition-colors"
          placeholder="Choose a username"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label className="text-sm text-text-secondary font-medium" htmlFor="setup-email">Email</label>
        <input
          id="setup-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          className="w-full rounded-xl bg-[var(--chrome-surface)] border border-[var(--chrome-border)] px-4 py-3 text-text-primary placeholder:text-text-secondary/70 focus:outline-none focus:border-accent/50 focus:ring-1 focus:ring-accent/30 transition-colors"
          placeholder="Enter your email"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label className="text-sm text-text-secondary font-medium" htmlFor="setup-password">Password</label>
        <input
          id="setup-password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          className="w-full rounded-xl bg-[var(--chrome-surface)] border border-[var(--chrome-border)] px-4 py-3 text-text-primary placeholder:text-text-secondary/70 focus:outline-none focus:border-accent/50 focus:ring-1 focus:ring-accent/30 transition-colors"
          placeholder="Choose a password"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label className="text-sm text-text-secondary font-medium" htmlFor="setup-confirm">Confirm password</label>
        <input
          id="setup-confirm"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          required
          className="w-full rounded-xl bg-[var(--chrome-surface)] border border-[var(--chrome-border)] px-4 py-3 text-text-primary placeholder:text-text-secondary/70 focus:outline-none focus:border-accent/50 focus:ring-1 focus:ring-accent/30 transition-colors"
          placeholder="Repeat your password"
        />
      </div>
      {/* Optional Google key */}
      <div className="rounded-xl border border-[var(--chrome-border)] bg-[var(--chrome-surface)]">
        <button
          type="button"
          onClick={() => setKeyOpen((v) => !v)}
          aria-expanded={keyOpen}
          className="flex w-full items-center justify-between px-4 py-3 text-left"
        >
          <span className="flex flex-col">
            <span className="text-sm text-text-primary font-medium">Google Cloud key</span>
            <span className="text-xs text-text-secondary/80">Needed for media generation. You can add it later.</span>
          </span>
          <ChevronDown
            size={16}
            className="text-text-secondary/80 transition-transform duration-200"
            style={{ transform: keyOpen ? "rotate(180deg)" : "rotate(0deg)" }}
          />
        </button>
        {keyOpen && (
          <div className="px-4 pb-4 flex flex-col gap-2">
            <textarea
              value={googleKey}
              onChange={(e) => setGoogleKey(e.target.value)}
              spellCheck={false}
              placeholder='Paste your service-account JSON, or upload the file'
              className="h-24 w-full resize-none rounded-lg bg-[var(--chrome-surface)] border border-[var(--chrome-border)] px-3 py-2 font-mono text-xs text-text-primary placeholder:text-text-secondary/70 focus:outline-none focus:border-accent/50 transition-colors"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="self-start flex min-h-10 items-center gap-1.5 rounded-lg bg-[var(--chrome-surface-hover)] px-3 py-1.5 text-xs text-text-secondary hover:text-text-primary transition-colors"
            >
              <Upload size={12} /> Upload .json
            </button>
            <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={handleKeyFile} />
          </div>
        )}
      </div>

      {error && <p role="alert" className="text-sm text-red-400 text-center">{error}</p>}
      <button
        type="submit"
        disabled={loading}
        className="mt-1 w-full rounded-xl bg-accent hover:bg-accent-hover text-black font-semibold py-3 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {loading ? "Creating account..." : "Create admin account"}
      </button>
      <p className="text-center text-xs text-text-secondary/80">
        This page is only available once and will be disabled after setup.
      </p>
    </form>
  );
}
