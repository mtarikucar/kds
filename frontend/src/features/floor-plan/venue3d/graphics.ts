/** What draws the 3D pictures on this device. */
export type Graphics = 'chip' | 'software' | 'none';

/** The processor plays the graphics chip: no device with this has time to spare. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;

/** Does a processor draw here, instead of a graphics chip? */
export function drawnBySoftware(gl: WebGL2RenderingContext): boolean {
  const plain = String(gl.getParameter(gl.RENDERER));
  // Some browsers only say who they are and keep the chip for those who ask.
  const more = /^(webkit|mozilla)/i.test(plain) && gl.getExtension('WEBGL_debug_renderer_info');
  return SOFTWARE.test(more ? String(gl.getParameter(more.UNMASKED_RENDERER_WEBGL)) : plain);
}

let known: Graphics | null = null;
/** Asked once; the context it takes is given back. */
export function graphics(): Graphics {
  if (known === null) {
    known = 'none';
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (gl) known = drawnBySoftware(gl) ? 'software' : 'chip';
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      // Then there is none.
    }
  }
  return known;
}
