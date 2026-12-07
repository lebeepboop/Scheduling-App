// Helpers for WhatsApp message text shown in the UI.

// Saved requests end with a "Please respond here: <link>" line so the BOSS
// can answer. On /r/[token] the boss is already there, so that final line is
// noise. Removes ONLY that final line (with its preceding blank line); the
// saved message itself is never changed.
export function stripResponseLine(message: string): string {
  const re = /\n*Please respond here: \S+[ \t]*$/;
  return message.replace(re, "").trimEnd();
}

// A wa.me URL carries the message URL-encoded in ?text=…; decoding it lets
// the UI show/copy the message after an API returns just the URL.
export function messageFromWaUrl(waUrl: string): string {
  try {
    const text = new URL(waUrl).searchParams.get("text");
    return text ?? "";
  } catch {
    return "";
  }
}
