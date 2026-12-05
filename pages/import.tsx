import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/router";
import { AppShell, Button, Card, ErrorState, Icon, PageHeader, Segmented, TextArea } from "@/components/ui";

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
    <AppShell>
      <PageHeader
        title={<>Add your <em>schedule</em></>}
        subtitle="Timetable, work roster or a lecturer's message. ILMU reads it into one calendar."
      />

      <Segmented<Mode>
        label="How do you want to add it?"
        value={mode}
        onChange={(m) => {
          setMode(m);
          setError(null);
        }}
        options={[
          { value: "paste", label: "Paste message", icon: "message" },
          { value: "file", label: "PDF / photo", icon: "file" },
        ]}
      />

      <Card>
        {mode === "paste" ? (
          <>
            <TextArea
              label="Message or timetable text"
              placeholder="e.g. Replacement class Thu 2–4pm at DK1…"
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={7}
            />
            <Button variant="link" size="sm" icon="sparkle" onClick={() => setText(SAMPLE)}>
              Use sample timetable
            </Button>
          </>
        ) : (
          <div
            className={`file-drop ${file ? "has-file" : ""}`}
            role="button"
            tabIndex={0}
            onClick={() => fileInput.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") fileInput.current?.click();
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              pickFile(e.dataTransfer.files[0] ?? null);
            }}
          >
            <Icon name={file ? "check" : "upload"} size={28} />
            <p style={{ margin: "8px 0 0" }}>
              {file ? file.name : "Tap to choose a timetable PDF or roster photo"}
            </p>
          </div>
        )}
        <input
          ref={fileInput}
          type="file"
          accept="application/pdf,image/*"
          hidden
          onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
        />
      </Card>

      {error && <ErrorState message={error} />}

      <Button icon="sparkle" onClick={parse} loading={busy}>
        {busy ? "ILMU is reading…" : "Read with ILMU"}
      </Button>
    </AppShell>
  );
}
