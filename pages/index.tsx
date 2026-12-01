import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/router";
import type { ParsedEvent } from "@/lib/ilmu";

type Mode = "paste" | "file";

const SAMPLE = `BAHAGIAN PENGURUSAN AKADEMIK — JADUAL WAKTU SEMESTER
Nama: THAM
TXL2063 DATA STRUCTURES | SEL | 08:00-10:00 | BK5 BLOCK C
TXL2063 DATA STRUCTURES (LAB) | KHA | 14:00-16:00 | MAKMAL 2
MPU3213 SANSKRIT CIVILISATION | ISN | 11:00-13:00 | DK1`;

export default function UploadPage() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("paste");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const pickFile = useCallback((f: File | null) => {
    if (!f) return;
    const ok =
      f.type === "application/pdf" || f.type.startsWith("image/");
    if (!ok) {
      setError("Upload a PDF or an image (screenshot of timetable/roster)");
      return;
    }
    setError(null);
    setFile(f);
  }, []);

  async function parse() {
    setBusy(true);
    setError(null);
    try {
      let body: object;
      if (mode === "paste") {
        if (!text.trim()) throw new Error("Paste the timetable or roster message first");
        body = { text };
      } else {
        if (!file) throw new Error("Choose a file first");
        const buf = await file.arrayBuffer();
        const base64 = btoa(
          new Uint8Array(buf).reduce((s, b) => s + String.fromCharCode(b), ""),
        );
        body = {
          file: { base64, mediaType: file.type },
          // Include the filename hint — timetable PDFs sometimes have useful headers
          text: file.name,
        };
      }

      const res = await fetch("/api/parse", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Parsing failed");

      // Hand the raw AI output to the Review page via sessionStorage —
      // the student checks and fixes it there before saving.
      sessionStorage.setItem(
        "pendingEvents",
        JSON.stringify({ events: data.events, source: mode === "paste" ? text : file?.name }),
      );
      router.push("/review");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="container">
      <h1>Upload your schedule</h1>
      <p className="subtitle">
        Add your class timetable and work roster. ILMU reads them into one calendar.
      </p>

      <div className="card">
        <div className="tabs">
          <button
            className={`tab ${mode === "paste" ? "active" : ""}`}
            onClick={() => setMode("paste")}
          >
            Paste message
          </button>
          <button
            className={`tab ${mode === "file" ? "active" : ""}`}
            onClick={() => setMode("file")}
          >
            PDF / screenshot
          </button>
        </div>

        {mode === "paste" ? (
          <textarea
            placeholder="Paste the lecturer's WhatsApp message or your timetable text here…"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        ) : (
          <div
            className={`file-drop ${file ? "has-file" : ""}`}
            onClick={() => fileInput.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              pickFile(e.dataTransfer.files[0] ?? null);
            }}
          >
            {file ? `✓ ${file.name}` : "Tap to choose a timetable PDF or roster screenshot"}
          </div>
        )}
        <input
          ref={fileInput}
          type="file"
          accept="application/pdf,image/*"
          hidden
          onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
        />

        {mode === "paste" && (
          <p style={{ fontSize: "0.85rem", color: "#777" }}>
            No example?{" "}
            <button
              style={{ background: "none", border: "none", color: "#1a5cff", cursor: "pointer", padding: 0 }}
              onClick={() => setText(SAMPLE)}
            >
              Use sample timetable
            </button>
          </p>
        )}

        {error && <div className="error">{error}</div>}

        <button className="btn" onClick={parse} disabled={busy}>
          {busy ? "ILMU is reading…" : "Read with ILMU"}
        </button>
      </div>
    </div>
  );
}
