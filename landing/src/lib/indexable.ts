/**
 * Whether a catalogue row carries enough text to be a page of its own in search.
 *
 * A service nobody has written details for renders as a name, one sentence and
 * four tabs saying "no details yet" — about 40 words. Google files that under
 * "Soft 404", and because the sitemap submits every SKU in five languages, two
 * such services put ten of them in front of it. The page stays open to visitors
 * and linked from /store; it returns to search on its own once its details are
 * filled in. Hardware is not judged here: its specs are the page's text.
 */
export function isIndexableProduct(p: {
  category?: string;
  details?: Record<string, unknown> | null;
}): boolean {
  if (p.category !== 'service') return true;
  const raw = p.details as Record<string, unknown> | null | undefined;
  const details = (raw?.tr ?? raw?.en ?? raw ?? {}) as Record<string, unknown>;
  return ['includes', 'steps', 'requirements', 'faq'].some(
    (k) => Array.isArray(details[k]) && (details[k] as unknown[]).length > 0,
  );
}
