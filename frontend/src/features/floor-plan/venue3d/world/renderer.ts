import * as THREE from 'three';

/**
 * A renderer for the venue on a clear ground. Throws where the device lacks
 * what the venue needs; `refused` is called when its driver turns down a
 * shader, which would leave the picture empty.
 */
export function openRenderer(refused: () => void, canvas?: HTMLCanvasElement): THREE.WebGLRenderer {
  const gl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, stencil: false });
  if (!gl.extensions.has('EXT_color_buffer_float') && !gl.extensions.has('EXT_color_buffer_half_float')) {
    gl.dispose();
    throw new Error('This device cannot keep the light of the 3D venue');
  }
  // Whatever a triangle has in one piece is the same at all of its corners.
  // Asked for its first corner, Apple's chips need not rewrite every shape.
  const corner = gl.getContext().getExtension('WEBGL_provoking_vertex');
  corner?.provokingVertexWEBGL(corner.FIRST_VERTEX_CONVENTION_WEBGL);
  gl.debug.onShaderError = (c, program, vertex, fragment) => {
    const said = [c.getProgramInfoLog(program), c.getShaderInfoLog(vertex), c.getShaderInfoLog(fragment)].filter(Boolean).join('\n');
    // Told like any other uncaught error, so that somebody hears of the device.
    window.reportError?.(new Error(`3D venue: shader refused: ${said.slice(0, 1500)}`));
    refused();
  };
  gl.setClearColor(0, 0);
  return gl;
}
