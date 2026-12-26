/** What the server takes in one upload. */
export const MAX_SCAN_BYTES = 24 * 1024 * 1024;

export const SCAN_ENDINGS = ['.spz', '.ply', '.splat', '.ksplat', '.sog'];

export type ScanProblem = 'type' | 'unreadable' | 'tooLarge';
export class ScanError extends Error {
  constructor(readonly problem: ScanProblem) {
    super(problem);
  }
}

/** Fainter splats go first: they are most of a file and least of the picture. */
const FAINT = [0.02, 0.1, 0.25];

/**
 * Turns whatever a scanning tool saved into a small .spz: no colours that
 * change with the angle, no splats one can hardly see. A phone has to load it.
 */
export async function prepareScan(file: File): Promise<Blob> {
  const name = file.name.toLowerCase();
  if (!SCAN_ENDINGS.some((e) => name.endsWith(e))) throw new ScanError('type');
  const { transcodeSpz } = await import('@sparkjsdev/spark');
  const raw = new Uint8Array(await file.arrayBuffer());
  for (const opacityThreshold of FAINT) {
    let bytes: Uint8Array;
    try {
      // Reading may take the bytes away, and there may be another round.
      ({ fileBytes: bytes } = await transcodeSpz({
        inputs: [{ fileBytes: raw.slice(), pathOrUrl: name }],
        maxSh: 0,
        opacityThreshold,
      }));
    } catch {
      throw new ScanError('unreadable');
    }
    if (bytes.length <= MAX_SCAN_BYTES) return new Blob([bytes as BlobPart]);
  }
  throw new ScanError('tooLarge');
}
