/** How far the evening has come: 0 in daylight, 1 once it is dark. */
export function eveningAt(date: Date, lat = 39): number {
  const start = Date.UTC(date.getFullYear(), 0, 0);
  const day = (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - start) / 86_400_000;
  const tilt = -23.44 * Math.cos((2 * Math.PI * (day + 10)) / 365);
  // Turkey keeps summer time all year: the sun is highest around one o'clock.
  const hour = date.getHours() + date.getMinutes() / 60;
  const angle = ((hour - 13) * 15 * Math.PI) / 180;
  const rad = Math.PI / 180;
  const height = Math.asin(
    Math.sin(lat * rad) * Math.sin(tilt * rad) + Math.cos(lat * rad) * Math.cos(tilt * rad) * Math.cos(angle),
  ) / rad;
  // Lamps come on while the sun is still a hand above the horizon.
  return Math.min(1, Math.max(0, (8 - height) / 12));
}
