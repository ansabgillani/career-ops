"use client";

import { useCallback, useEffect, useState } from "react";
import { FolderDown } from "lucide-react";
import type { ApplyNow } from "@/lib/apply/apply-now";

/**
 * Where this job's files are in ~/Desktop/Apply Now. Saving a CV puts them
 * there; the button is for CVs saved before that, or a folder the user removed.
 */
export function ApplyNowButton({ report, className }: { report: number; className: string }) {
  const [state, setState] = useState<ApplyNow | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/apply-now?report=${report}`);
      setState(res.ok ? (await res.json()).state : null);
    } catch {
      setState(null);
    }
  }, [report]);

  useEffect(() => {
    void load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [load]);

  async function fill() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/apply-now", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ report }) });
      const body = await res.json();
      if (res.ok) setState(body.state ?? null);
      else setError(body.error || "Could not fill the Apply Now folder.");
    } catch {
      setError("Could not fill the Apply Now folder.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {state === null && (
        <button type="button" className={className} disabled={busy} onClick={fill} title="Put this job's CV and cover letter in the Apply Now folder on your Desktop">
          <FolderDown className="size-3.5" /> Get files ready
        </button>
      )}
      <span role="status" className={state ? "basis-full text-xs text-muted" : "sr-only"}>
        {state && (
          <>
            Ready to attach: <span className="font-medium text-emerald-800 dark:text-emerald-400">Desktop › Apply Now › {state.folder}</span> ({state.files.length > 1 ? "CV and cover letter" : "CV only"})
          </>
        )}
      </span>
      {error && <span role="alert" className="basis-full text-xs text-red-700 dark:text-red-400">{error}</span>}
    </>
  );
}
