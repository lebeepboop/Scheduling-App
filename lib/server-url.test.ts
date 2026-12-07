import assert from "node:assert/strict";
import { appBaseUrl } from "./server-url";

function withEnv(env: Record<string, string | undefined>): () => void {
  const keys = ["APP_BASE_URL", "VERCEL_ENV", "VERCEL_PROJECT_PRODUCTION_URL", "VERCEL_URL"];
  const old = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  for (const k of keys) {
    if (env[k] === undefined) delete process.env[k];
    else process.env[k] = env[k];
  }
  return () => {
    for (const k of keys) {
      if (old[k] === undefined) delete process.env[k];
      else process.env[k] = old[k];
    }
  };
}

const tests: [string, () => void][] = [
  ["APP_BASE_URL wins over everything", () => {
    const restore = withEnv({ APP_BASE_URL: "https://bolehoff.my", VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "prod.vercel.app", VERCEL_URL: "preview.vercel.app" });
    try { assert.equal(appBaseUrl(), "https://bolehoff.my"); } finally { restore(); }
  }],
  ["blank APP_BASE_URL is skipped", () => {
    const restore = withEnv({ APP_BASE_URL: "  ", VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "prod.vercel.app" });
    try { assert.equal(appBaseUrl(), "https://prod.vercel.app"); } finally { restore(); }
  }],
  ["production project URL is used only when VERCEL_ENV is production", () => {
    const restore = withEnv({ VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "prod.vercel.app", VERCEL_URL: "preview.vercel.app" });
    try { assert.equal(appBaseUrl(), "https://prod.vercel.app"); } finally { restore(); }
    const restore2 = withEnv({ VERCEL_ENV: "preview", VERCEL_PROJECT_PRODUCTION_URL: "prod.vercel.app", VERCEL_URL: "preview.vercel.app" });
    try { assert.equal(appBaseUrl(), "https://preview.vercel.app"); } finally { restore2(); }
  }],
  ["VERCEL_URL (preview) comes next, with https://", () => {
    const restore = withEnv({ VERCEL_ENV: "preview", VERCEL_URL: "bolehoff-preview.vercel.app" });
    try { assert.equal(appBaseUrl(), "https://bolehoff-preview.vercel.app"); } finally { restore(); }
  }],
  ["localhost is the last fallback", () => {
    const restore = withEnv({});
    try { assert.equal(appBaseUrl(), "http://localhost:3000"); } finally { restore(); }
  }],
  ["trailing slashes are removed", () => {
    const restore = withEnv({ APP_BASE_URL: "https://bolehoff.my/" });
    try { assert.equal(appBaseUrl(), "https://bolehoff.my"); } finally { restore(); }
  }],
];

for (const [name, fn] of tests) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    console.error(`FAIL - ${name}`);
    throw err;
  }
}
console.log(`All ${tests.length} server-url tests passed`);
