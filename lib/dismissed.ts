// localStorage-backed dismissal flags, keyed by whatever the caller wants
// (request id + event id, or key + month). Safe on first render / SSR.

export function isDismissed(key: string): boolean {
  try {
    return window.localStorage.getItem(`sk:dismissed:${key}`) === "1";
  } catch {
    return false;
  }
}

export function dismiss(key: string): void {
  try {
    window.localStorage.setItem(`sk:dismissed:${key}`, "1");
  } catch {
    // private mode etc. — dismissal just won't persist
  }
}
