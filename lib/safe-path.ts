// "next" query values are used to send the student back to where they were
// after signing in. Only paths on our own site are allowed — a value like
// "//other.com" or "https://other.com" would send them somewhere else, and
// "/\other.com" is parsed by browsers as a protocol-relative URL too.

export function safeNextPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (!v.startsWith("/")) return null;
  // Reject protocol-relative ("//…") and backslash tricks ("/\…").
  if (v.startsWith("//") || v.startsWith("/\\")) return null;
  // Reject control characters: "/<tab>evil.com" is parsed by browsers with
  // the tab removed and would leave our site.
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(v)) return null;
  // Reject embedded backslashes and anything that looks like a full URL.
  if (v.includes("\\") || /:\/\//.test(v)) return null;
  // Final check: resolving against our site must stay on our origin.
  try {
    if (new URL(v, "https://bolehoff.example").origin !== "https://bolehoff.example") {
      return null;
    }
  } catch {
    return null;
  }
  return v;
}

// Full URL (or path) for /calendar honouring a safe "next".
export function calendarNextUrl(next: unknown): string {
  const path = safeNextPath(next);
  return path ? `/calendar?next=${encodeURIComponent(path)}` : "/calendar";
}

// The redirect target after sign-in on /calendar: the safe next path, else /calendar.
export function redirectAfterSignIn(next: unknown): string {
  return safeNextPath(next) ?? "/calendar";
}
