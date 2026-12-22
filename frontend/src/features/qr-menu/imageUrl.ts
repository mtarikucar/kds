/** Absolute URL of an uploaded image (the API stores relative paths). */
export function menuImageUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const path = url.replace(/\\/g, '/');
  if (/^https?:\/\//.test(path)) return path;
  const base = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/api$/, '');
  return `${base}/${path.replace(/^\//, '')}`;
}
