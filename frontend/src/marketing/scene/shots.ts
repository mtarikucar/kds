import type { Shot } from './engine';

/** Camera positions around the same room, one per moment of the day. */
export const SHOTS = {
  open: { from: [20.5, 18.4, 27.3], at: [0, 0.2, 1.6], evening: 0, shift: [0.235, 0.03], shiftTall: [0, 0.2], tall: 1.75 },
  phone: { from: [10.5, 7.4, 13.5], at: [2.5, 0.7, 0.2], evening: 0.1, shift: [0.17, 0], shiftTall: [0, -0.24], tall: 1.5 },
  kitchen: { from: [-3, 6.4, 8.5], at: [2.9, 1.2, -3.4], evening: 0.3, shift: [0.17, 0], shiftTall: [0, -0.24], tall: 1.5 },
  evening: { from: [-17, 16, 25], at: [0, 0.2, 1.6], evening: 1, shift: [0.2, 0.02], shiftTall: [0, -0.2], tall: 1.75 },
  closed: { from: [3, 9, 32], at: [0, 1.2, 1], evening: 1, shift: [0.2, 0.02], shiftTall: [0, -0.2], tall: 1.75 },
  /** Beside the sign-in form; the panel is tall and narrow. */
  signIn: { from: [13, 13, 21], at: [0, 0.4, 1.4], evening: 1, shift: [0, 0.1], shiftTall: [0, 0.12], tall: 1.75 },
  signInDay: { from: [13, 13, 21], at: [0, 0.4, 1.4], evening: 0, shift: [0, 0.1], shiftTall: [0, 0.12], tall: 1.75 },
} satisfies Record<string, Shot>;
