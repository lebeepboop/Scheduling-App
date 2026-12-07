import { useState } from "react";
import { Button, Card, ui, type IconName } from "@/components/ui";
import { messageFromWaUrl } from "@/lib/message-text";

// Shown after an API call prepares a WhatsApp message: the student taps a
// REAL link (new tab — window.open after a fetch is blocked on phones),
// copies the message, and goes back. Never says "sent": we can't know that.

export function MessageReady({
  title,
  intro,
  waUrl,
  links,
  onBack,
}: {
  title: string;
  intro: string;
  /** Full wa.me URL built by the server. The message text is decoded from it,
   * so the preview and copy ALWAYS include the /r/ or /c/ link. */
  waUrl: string;
  /** Where to go next. */
  links?: { href: string; label: string; icon: IconName }[];
  onBack?: () => void;
}) {
  const text = messageFromWaUrl(waUrl);
  const [copied, setCopied] = useState<"yes" | "fail" | null>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("yes");
    } catch {
      // Fallback for browsers/pages without clipboard permission.
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        setCopied(ok ? "yes" : "fail");
      } catch {
        setCopied("fail");
      }
    }
  }

  return (
    <Card>
      <h2 style={{ margin: "0 0 6px", fontSize: "1.15rem" }}>{title}</h2>
      <p style={{ margin: "0 0 12px", color: "var(--text-2)" }}>{intro}</p>
      <Button variant="brand" icon="whatsapp" external href={waUrl}>
        Open WhatsApp
      </Button>
      <div className={ui.row} style={{ flexWrap: "wrap" }}>
        <Button variant="ghost" icon={copied === "yes" ? "check" : "download"} onClick={copy}>
          {copied === "yes" ? "Copied" : "Copy message"}
        </Button>
        {onBack && (
          <Button variant="ghost" onClick={onBack}>
            Close
          </Button>
        )}
      </div>
      {copied === "fail" && (
        <p style={{ color: "var(--text-2)", fontSize: "0.85rem" }}>
          Copying failed — select the message below and copy it manually.
        </p>
      )}
      <p
        style={{
          margin: "12px 0 0",
          padding: "10px 12px",
          borderRadius: "var(--radius)",
          background: "var(--surface-2)",
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          fontSize: "0.9rem",
          color: "var(--text-2)",
        }}
      >
        {text}
      </p>
      {links && (
        <div className={ui.stack} style={{ marginTop: 14 }}>
          {links.map((l) => (
            <Button key={l.href} variant="ghost" icon={l.icon} href={l.href}>
              {l.label}
            </Button>
          ))}
        </div>
      )}
    </Card>
  );
}
