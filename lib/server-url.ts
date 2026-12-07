// Server-side helpers for building absolute URLs in API routes (WhatsApp
// messages etc.). Order:
//   a. APP_BASE_URL, when set and not blank
//   b. https:// + VERCEL_PROJECT_PRODUCTION_URL, only in production deploys
//      (VERCEL_ENV === "production")
//   c. https:// + VERCEL_URL (preview deployments)
//   d. http://localhost:3000
// VERCEL_URL alone would point visitors at a Vercel login page, so it is
// only used for previews and only after the production address.

export function appBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const from = (value: string | undefined, prefix = ""): string | null => {
    if (!value || value.trim() === "") return null;
    return `${prefix}${value}`.replace(/\/+$/, "");
  };

  return (
    from(env.APP_BASE_URL) ??
    (env.VERCEL_ENV === "production"
      ? from(env.VERCEL_PROJECT_PRODUCTION_URL, "https://")
      : null) ??
    from(env.VERCEL_URL, "https://") ??
    "http://localhost:3000"
  );
}
