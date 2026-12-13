"use client";
/** Small progressive enhancements. Every page works without JavaScript. */
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState } from "react";

export function NavToggle() {
  return (
    <button className="nav-toggle" type="button" aria-expanded="false" aria-label="Menu" onClick={(e) => {
      const header = e.currentTarget.closest(".site-header");
      const open = header?.classList.toggle("open") ?? false;
      e.currentTarget.setAttribute("aria-expanded", open ? "true" : "false");
    }}>☰</button>
  );
}

/** Removes the flash cookie once its messages are on screen. */
export function FlashSeen() {
  useEffect(() => {
    document.cookie = "flash=; Max-Age=0; path=/";
  }, []);
  return null;
}

/** A select or checkbox that submits its form when changed. */
export function AutoSubmit({ children }: { children: ReactNode }) {
  return (
    <span className="contents" onChange={(e) => (e.target as HTMLInputElement).form?.requestSubmit()}>{children}</span>
  );
}

export function ConfirmButton({ message, children, className }: { message: string; children: ReactNode; className?: string }) {
  return (
    <button className={className} type="submit" onClick={(e) => {
      if (!window.confirm(message)) e.preventDefault();
    }}>{children}</button>
  );
}

/** File input in a drop zone that shows the chosen file names. */
export function Dropzone({ name, multiple = false, required = false, empty, help, id }: {
  name: string; multiple?: boolean; required?: boolean; empty: string; help?: string; id?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [labelText, setLabel] = useState(empty);
  const [drag, setDrag] = useState(false);
  const show = () => {
    const files = input.current?.files;
    const n = files?.length ?? 0;
    setLabel(n ? (n === 1 ? files![0].name : `${n} files selected`) : empty);
  };
  return (
    <div className={`dropzone${drag ? " drag" : ""}`}
      onDragEnter={(e) => { e.preventDefault(); setDrag(true); }}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={(e) => { e.preventDefault(); setDrag(false); }}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        if (input.current && e.dataTransfer?.files.length) {
          input.current.files = e.dataTransfer.files;
          show();
        }
      }}>
      <strong>{labelText}</strong>
      <input ref={input} id={id} type="file" name={name} multiple={multiple} required={required}
        accept=".pdf,.docx,.txt" aria-label={empty} onChange={show} />
      {help ? <span className="helptext">{help}</span> : null}
    </div>
  );
}

/** Pipeline: change a candidate's stage inline. */
export function StageSelect({ url, value, stages, id }: { url: string; value: string; stages: [string, string][]; id: string }) {
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  return (
    <select id={id} defaultValue={value} disabled={busy} className={saved ? "saved" : undefined} onChange={async (e) => {
      setBusy(true);
      try {
        const r = await fetch(url, { method: "POST", body: new URLSearchParams({ stage: e.target.value }),
          headers: { "X-Requested-With": "fetch" }, credentials: "same-origin" });
        if (!r.ok) throw new Error("failed");
        setSaved(true);
      } catch {
        window.alert("Could not update the stage. Please try again.");
      } finally {
        setBusy(false);
      }
    }}>
      {stages.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
    </select>
  );
}

/** Polls while resumes are being analysed, then refreshes the page. */
export function PendingPoller({ url, initial, children }: { url: string; initial: number | null; children?: ReactNode }) {
  const router = useRouter();
  const [pending, setPending] = useState(initial);
  useEffect(() => {
    const timer = setInterval(async () => {
      try {
        const d = await (await fetch(url, { credentials: "same-origin" })).json();
        setPending(d.pending);
        if (d.pending === 0) {
          clearInterval(timer);
          router.refresh();
        }
      } catch {
        clearInterval(timer);
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [url, router]);
  return (
    <div className="progress-banner mt-2" role="status">
      <span className="spinner" aria-hidden="true" />
      <span>{children ?? "Analysing"} {pending !== null ? <strong>{pending}</strong> : null}{pending !== null ? " resume(s)… this page refreshes when done." : "…"}</span>
    </div>
  );
}

/** Job form: fill the screening requirements from the description. */
export function DetectRequirements({ url }: { url: string }) {
  const [status, setStatus] = useState("");
  return (
    <div className="flex mb-2">
      <button type="button" className="btn btn-accent btn-sm" onClick={async (e) => {
        const form = e.currentTarget.closest("form")!;
        const field = (name: string) => form.querySelector<HTMLInputElement>(`[name=${name}]`)!;
        setStatus("Reading the description…");
        try {
          const r = await fetch(url, { method: "POST", credentials: "same-origin",
            body: new URLSearchParams({ description: field("description").value, title: field("title").value }) });
          const d = await r.json();
          if (!d.ok) return setStatus(d.error || "Could not analyse the description.");
          if (d.must_have.length) field("must_have").value = d.must_have.join(", ");
          if (d.nice_to_have.length) field("nice_to_have").value = d.nice_to_have.join(", ");
          if (d.min_years && !field("min_years").value) field("min_years").value = String(d.min_years);
          if (d.education_level && !field("education_level").value) field("education_level").value = String(d.education_level);
          setStatus(`Detected ${d.must_have.length} must-have and ${d.nice_to_have.length} nice-to-have skills. ` +
            "Review and edit before saving.");
        } catch {
          setStatus("Could not analyse the description.");
        }
      }}>Detect requirements from description</button>
      <span className="small muted" aria-live="polite">{status}</span>
    </div>
  );
}
