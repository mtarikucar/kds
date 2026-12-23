/** A camera position with the time of day. */
export interface Shot {
  /** What it looks at: metres from the middle of the hall, y up. */
  at: [number, number, number];
  /** Degrees from straight in front, positive to the right. */
  turn: number;
  /** Degrees down onto the room. */
  tilt: number;
  /** Metres away. */
  far: number;
  /** 0 = noon, 1 = evening. */
  evening: number;
  /** Where the subject sits in the frame, as a share of width/height off centre. */
  shift?: [number, number];
  /** Same for portrait screens. */
  shiftTall?: [number, number];
  /** Extra distance on portrait screens. */
  tall?: number;
}

/** Camera positions around the same room, one per moment of the day. */
export const SHOTS = {
  open: { at: [0, 0.2, 1.6], turn: 38, tilt: 29, far: 103, evening: 0, shift: [0.2, 0.03], shiftTall: [0, 0.2], tall: 2.05 },
  phone: { at: [2.3, 0.9, 0.2], turn: 31, tilt: 23, far: 44, evening: 0, shift: [0.17, 0], shiftTall: [0, -0.27], tall: 1.5 },
  kitchen: { at: [2.6, 1.2, -3.4], turn: -26, tilt: 21, far: 37, evening: 0, shift: [0.17, 0], shiftTall: [0.13, -0.24], tall: 1.5 },
  evening: { at: [0, 0.2, 1.6], turn: -36, tilt: 29, far: 106, evening: 1, shift: [0.19, 0.01], shiftTall: [0, -0.2], tall: 1.95 },
  closed: { at: [0, 1.2, 1], turn: 0, tilt: 15, far: 88, evening: 1, shift: [0.2, 0.02], shiftTall: [0, -0.2], tall: 1.85 },
  /** Beside the sign-in form; the panel is tall and narrow. */
  signIn: { at: [0, 0.4, 1.4], turn: 34, tilt: 28, far: 75, evening: 1, shift: [0.025, 0.1], shiftTall: [0, 0.12], tall: 1.75 },
  signInDay: { at: [0, 0.4, 1.4], turn: 34, tilt: 28, far: 75, evening: 0, shift: [0.025, 0.1], shiftTall: [0, 0.12], tall: 1.75 },
} satisfies Record<string, Shot>;
