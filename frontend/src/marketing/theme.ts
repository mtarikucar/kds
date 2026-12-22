// Shared brand tokens for the marketing landing pages. Extends the palette the
// original LandingPage.tsx established so home, pricing and module pages stay
// visually consistent. Kept as plain constants (not a Tailwind plugin) so we can
// use them in inline styles and arbitrary Tailwind values interchangeably.

export const C = {
  /** Aubergine: text, and the night. */
  ink: "#2c1226",
  inkSoft: "#6b5163",
  paper: "#fffaf4",
  line: "#ecdccd",
  /** Buttons; dark enough for white text. */
  hot: "#d4490a",
  hotDark: "#b03a05",
  peach: "#ffd9bd",
  teal: "#0c5458",
} as const;

// Display face (loaded globally in index.html). Body font is Inter (default).
export const display = { fontFamily: '"Gabarito", "Trebuchet MS", system-ui, sans-serif' } as const;
