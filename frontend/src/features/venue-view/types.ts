import type { FloorZone } from '../../types';

/** A point in a scan: x, y, z in the scan's own space, as its file has them. */
export type Point = [number, number, number];

/** Where one stands and what one looks at. */
export interface ScanView {
  eye: Point;
  aim: Point;
}

/** A table marked in a scan, with how the place looks from there. */
export interface ScanSpot {
  tableId: string;
  at: Point;
  view?: ScanView;
}

export interface GuestScan {
  fileUrl: string;
  sizeBytes: number;
  flipped: boolean;
  start: ScanView | null;
  spots: ScanSpot[];
}

export interface VenueScan extends GuestScan {
  splats: number;
  isPublished: boolean;
}

export interface VenueViewTable {
  id: string;
  number: string;
  capacity: number;
  zoneName: string | null;
  viewPhotoUrl: string | null;
}

/** The restaurant's side. */
export interface VenueView {
  scan: VenueScan | null;
  tables: VenueViewTable[];
}

/** What a guest gets to see while picking a table. */
export interface GuestVenue {
  zones: FloorZone[];
  scan: GuestScan | null;
  /** Photos of the view, by table. */
  photos: Record<string, string>;
}
