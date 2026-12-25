/** Is `mine` older than `oldest`? Compares 1.10.0 with 1.9.3 as versions, not as text. */
export function isOlder(mine: string, oldest: string): boolean {
  const a = mine.split('.').map(Number);
  const b = oldest.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return d < 0;
  }
  return false;
}
