/** "0555 111 22 33" / "+90 555..." → "+905551112233"; null when not a number. */
export function normalizeWhatsApp(raw: string): string | null {
  let d = raw.replace(/[^\d+]/g, '');
  if (!d) return null;
  if (d.startsWith('00')) d = '+' + d.slice(2);
  else if (d.startsWith('0')) d = '+90' + d.slice(1);
  else if (!d.startsWith('+')) d = (d.length === 10 ? '+90' : '+') + d;
  return /^\+[1-9]\d{7,14}$/.test(d) ? d : null;
}
