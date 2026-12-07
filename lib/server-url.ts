// Server-side helpers for building absolute URLs in API routes (WhatsApp
// messages etc.). Reads APP_BASE_URL, falling back to VERCEL_URL / localhost.

export function appBaseUrl(): string {
  return (
    process.env.APP_BASE_URL ??
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000")
  ).replace(/\/$/, "");
}
