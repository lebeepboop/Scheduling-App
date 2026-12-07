import { useCallback, useRef, useState, type ReactNode } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import type { ParsedEvent } from "@/lib/ilmu";
import { fitWithin, imageUploadMode, MAX_IMAGE_BYTES } from "@/lib/image-size";
import { Button, Card, ErrorState, Icon, Segmented, TextArea } from "@/components/ui";

// "Paste or upload, then ILMU reads it." Shared by the student import page
// and the boss roster page. The caller decides what happens with the result.

type Mode = "paste" | "file";

const CANNOT_READ_PHOTO = "We can't read this photo. Take a screenshot of it and upload that.";
const PHOTO_STILL_TOO_BIG = "This photo is still too large after shrinking. Take a screenshot of it and upload that.";
const PDF_TOO_BIG = "This PDF is over 3 MB. Take a screenshot of the timetable and upload that, or paste the text instead.";
const MAX_PDF_BYTES = 3 * 1024 * 1024;

// Shrink a photo in the browser: longest side at most 2000px, JPEG on a
// white background, lowering quality until it fits the size budget.
// Rotation is kept: browsers apply EXIF orientation when drawing <img> to
// a canvas. With forceConvert the canvas runs even for small files (HEIC
// and other formats ILMU can't read are always converted to JPEG).
// Throws when the photo is still over budget at the lowest quality.
async function shrinkImage(file: File, forceConvert = false): Promise<File> {
  if (!forceConvert && file.size <= MAX_IMAGE_BYTES) return file;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("decode-failed"));
      el.src = url;
    });
    const { width, height } = fitWithin(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas-failed");
    ctx.fillStyle = "#ffffff"; // white background for transparent photos
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    let last: Blob | null = null;
    for (const quality of [0.9, 0.75, 0.6, 0.5, 0.4]) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), "image/jpeg", quality),
      );
      if (!blob) throw new Error("canvas-failed");
      last = blob;
      if (blob.size <= MAX_IMAGE_BYTES) {
        const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
        return new File([blob], name, { type: "image/jpeg" });
      }
    }
    // Still over budget at the lowest quality — refuse instead of failing
    // on the server later.
    if (last && last.size > MAX_IMAGE_BYTES) {
      throw new Error(PHOTO_STILL_TOO_BIG);
    }
    const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    return new File([last as Blob], name, { type: "image/jpeg" });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function ScheduleReader({
  onRead,
  onSignedOut,
  disabled,
  initialMode = "paste",
  sample,
  textLabel,
  textPlaceholder,
  fileLabel,
  fallback,
}: {
  onRead: (events: ParsedEvent[], source: string) => void;
  /** The session ended while the page was open. */
  onSignedOut: () => void;
  disabled?: boolean;
  initialMode?: Mode;
  sample?: string;
  textLabel: string;
  textPlaceholder: string;
  fileLabel: string;
  /** Shown with an error, e.g. an "Add by hand" button. */
  fallback?: ReactNode;
}) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const pickFile = useCallback((f: File | null) => {
    if (!f) return;
    // Some browsers give HEIC/HEIF or PDF an empty type — accept them by
    // extension too.
    const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
    const isPdf = f.type === "application/pdf" || ext === "pdf";
    const heicByExt = ext === "heic" || ext === "heif";
    const ok = isPdf || f.type.startsWith("image/") || heicByExt;
    if (!ok) {
      setError("Upload a PDF or an image (screenshot of timetable/roster)");
      return;
    }
    if (isPdf && f.size > MAX_PDF_BYTES) {
      setError(PDF_TOO_BIG);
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
        // Send well-supported small images unchanged; convert everything
        // else (HEIC, unknown types, oversized files) to JPEG via canvas.
        let upload: File = file;
        if (imageUploadMode(file) === "convert") {
          try {
            upload = await shrinkImage(file, true);
          } catch (e: any) {
            if (e?.message === "decode-failed") throw new Error(CANNOT_READ_PHOTO);
            throw e;
          }
        }
        const buf = await upload.arrayBuffer();
        const base64 = btoa(
          new Uint8Array(buf).reduce((s, b) => s + String.fromCharCode(b), ""),
        );
        // PDFs are always labelled application/pdf, even when the browser
        // gave the file an empty type.
        const ext = upload.name.split(".").pop()?.toLowerCase() ?? "";
        const isPdfUpload = upload.type === "application/pdf" || ext === "pdf";
        body = {
          file: { base64, mediaType: isPdfUpload ? "application/pdf" : upload.type },
          // Include the filename hint — timetable PDFs sometimes have useful headers
          text: upload.name,
        };
      }

      // Fresh session: a page left open for a long time still works. If the
      // session is gone, sign in first.
      const { data: sessionData } = await supabaseBrowser().auth.getSession();
      const fresh = sessionData.session;
      if (!fresh) {
        onSignedOut();
        return;
      }

      const res = await fetch("/api/parse", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${fresh.access_token}`,
        },
        body: JSON.stringify(body),
      });
      const raw = await res.text();
      let data: any;
      try {
        data = JSON.parse(raw);
      } catch {
        throw new Error("Something went wrong on our side. Please try again in a moment.");
      }
      if (!res.ok) throw new Error(data.error ?? "Parsing failed");

      onRead(data.events, mode === "paste" ? text : (file?.name ?? ""));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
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
              label={textLabel}
              placeholder={textPlaceholder}
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={7}
            />
            {sample && (
              <Button variant="link" size="sm" icon="sparkle" onClick={() => setText(sample)}>
                Use sample timetable
              </Button>
            )}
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
              {file ? file.name : fileLabel}
            </p>
          </div>
        )}
        <input
          ref={fileInput}
          type="file"
          accept="application/pdf,image/*,.heic,.heif"
          hidden
          onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
        />
      </Card>

      {error && <ErrorState message={error} />}
      {error && fallback}

      <Button icon="sparkle" onClick={parse} loading={busy} disabled={disabled}>
        {busy ? "ILMU is reading…" : "Read with ILMU"}
      </Button>
    </>
  );
}
