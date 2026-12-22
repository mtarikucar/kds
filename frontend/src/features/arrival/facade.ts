/** Drawn four times larger than shown, so that it stays crisp up close. */
export const FACADE_SCALE = 4;

/**
 * Two storeys of two windows each: 16 x 13 px on the map, which is about
 * 7 x 6 m at the zoom the facades are shown.
 */
export function drawFacade(wall: string, glass: string): ImageData {
  const canvas = document.createElement('canvas');
  canvas.width = 16 * FACADE_SCALE;
  canvas.height = 13 * FACADE_SCALE;
  const g = canvas.getContext('2d')!;
  g.fillStyle = wall;
  g.fillRect(0, 0, canvas.width, canvas.height);
  for (let floor = 0; floor < 2; floor++) {
    const top = floor * 26;
    g.fillStyle = 'rgba(60,45,30,0.14)';
    g.fillRect(0, top + 24, canvas.width, 2);
    for (let i = 0; i < 2; i++) {
      const left = i * 32 + 9;
      g.fillStyle = 'rgba(255,255,255,0.75)';
      g.fillRect(left - 2, top + 5, 18, 17);
      g.fillStyle = glass;
      g.fillRect(left, top + 7, 14, 13);
      g.fillStyle = 'rgba(255,255,255,0.28)';
      g.fillRect(left, top + 7, 6, 13);
    }
  }
  return g.getImageData(0, 0, canvas.width, canvas.height);
}
