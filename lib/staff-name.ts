// Kept apart from workplace-rules.ts (which needs node's crypto) so browser
// pages can use it too.

/** Collapse extra spaces and lowercase, for case-insensitive staff names. */
export function normalizeStaffName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}
