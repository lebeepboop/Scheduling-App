// Pure helpers for the WhatsApp hand-off (Module 3). Everything here is
// deterministic and unit-tested — no network calls, no Supabase.

// Normalize a Malaysian mobile number to wa.me format: digits only, country
// code 60, no leading + or 0. "012-345 6789" -> "60123456789".
export function normalizeMyPhone(input: string): string {
  let digits = input.replace(/\D/g, "");
  // Strip the international prefix if present.
  if (digits.startsWith("0060")) digits = digits.slice(4);
  else if (digits.startsWith("60")) digits = digits.slice(2);
  // Strip the domestic trunk 0 (012 -> 12).
  if (digits.startsWith("0")) digits = digits.slice(1);
  // Malaysian mobiles: 1[0-9] followed by 8–9 digits (e.g. 123456789).
  if (!/^1[0-9]{8,9}$/.test(digits)) {
    throw new Error("Not a valid Malaysian mobile number");
  }
  return `60${digits}`;
}

// Build the wa.me deep link with the message prefilled.
export function buildWaUrl(phone: string, message: string): string {
  const normalized = normalizeMyPhone(phone);
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}
