// Fixed fallback templates (Module 3): the student's manual request and the
// nudge fallback, so both features still work when ILMU is down. Pure and
// tested — never called with unformatted dates.

import type { RequestLanguage } from "./request-schema";

export interface ManualRequestInput {
  dateFormatted: string; // e.g. "Sat, 9 Jan 2027" (formatMyDate)
  reason: string;
  bossName: string;
  coverName?: string | null; // coworker who agreed to cover, if any
}

// Student → boss, written by the student ("Write it myself") when ILMU is
// unavailable. Fully editable before sending.
export function manualRequestMessage(
  lang: RequestLanguage,
  input: ManualRequestInput,
): string {
  const cover = input.coverName
    ? lang === "bm"
      ? ` Rakan sekerja ${input.coverName} telah bersetuju untuk cover shift saya.`
      : lang === "manglish"
        ? ` ${input.coverName} has agreed to cover my shift.`
        : ` ${input.coverName} has kindly agreed to cover my shift.`
    : "";
  if (lang === "bm") {
    return (
      `Hai ${input.bossName}! Saya ingin meminta cuti pada ${input.dateFormatted} sebab ${input.reason}.${cover} ` +
      `Boleh saya tahu kalau boleh? Terima kasih!`
    );
  }
  if (lang === "manglish") {
    return (
      `Hi ${input.bossName}! Can I take ${input.dateFormatted} off? ${input.reason}.${cover} ` +
      `Can you let me know? Thanks boss!`
    );
  }
  return (
    `Hi ${input.bossName}! I'd like to request the day off on ${input.dateFormatted} because ${input.reason}.${cover} ` +
    `Could you please let me know? Thank you!`
  );
}

// Nudge fallback (ILMU down): short, friendly, in the request's language.
export function nudgeFallbackMessage(
  lang: RequestLanguage,
  bossName: string,
  dateFormatted: string,
  reason: string,
): string {
  if (lang === "bm") {
    return `Hai ${bossName}! Maaf mengganggu — ingin ingatkan tentang permintaan cuti saya pada ${dateFormatted} (${reason}). Terima kasih!`;
  }
  if (lang === "manglish") {
    return `Hi ${bossName}! Sorry to disturb — just a small reminder about my request for ${dateFormatted} (${reason}). Thanks boss!`;
  }
  return `Hi ${bossName}! Just a friendly reminder about my request for ${dateFormatted} (${reason}). Thank you!`;
}
