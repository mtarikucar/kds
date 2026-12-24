import { color, looks, radius, shadow, weight } from './tailwind.looks.js';

/**
 * Tailwind's stock hues are folded into the scales of the design on purpose. A
 * screen that says `blue-600` or `gray-500` still lands inside the palette, so
 * nothing can drift back to a rainbow of button and badge colours. The values
 * live in tailwind.looks.js.
 */
const ink = color('ink');
const petrol = color('petrol');
const cherry = color('cherry');
const sun = color('sun');
const leaf = color('leaf');

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      colors: {
        // Semantic colors using CSS variables
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",

        // The one colour that says "press me"
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
          hover: "hsl(var(--primary-hover))",
          ...color('primary'),
        },

        // QR menu: the restaurant's own colours, set per menu by
        // features/qr-menu/theme.ts
        qr: {
          primary: 'var(--qr-primary)',
          'on-primary': 'var(--qr-on-primary)',
          accent: 'var(--qr-accent)',
          soft: 'var(--qr-soft)',
          bg: 'var(--qr-bg)',
          surface: 'var(--qr-surface)',
          ink: 'var(--qr-ink)',
          muted: 'var(--qr-muted)',
          line: 'var(--qr-line)',
        },

        // Secondary
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },

        slate: ink, gray: ink, neutral: ink, stone: ink,
        orange: color('clay'),
        blue: petrol, sky: petrol, cyan: petrol, teal: petrol, indigo: petrol,
        pink: cherry, rose: cherry, purple: cherry, violet: cherry, fuchsia: cherry,
        amber: sun, yellow: sun,
        green: leaf, emerald: leaf, lime: leaf,
        red: color('brick'),

        // Destructive
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },

        // Success
        success: {
          DEFAULT: "hsl(var(--success))",
          foreground: "hsl(var(--success-foreground))",
          ...leaf,
        },

        // Warning
        warning: {
          DEFAULT: "hsl(var(--warning))",
          foreground: "hsl(var(--warning-foreground))",
          ...sun,
        },

        // Muted
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },

        // Accent
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },

        // Popover
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },

        // Card
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
      },

      boxShadow: shadow,
      borderRadius: radius,
      fontWeight: weight,

      // Nothing on a till or a phone in a kitchen is smaller than 14px.
      fontSize: {
        'xs': ['0.875rem', { lineHeight: '1.25rem' }],
        'sm': ['0.9375rem', { lineHeight: '1.375rem' }],
      },

      fontFamily: {
        sans: 'var(--font-sans)',
        heading: 'var(--font-heading)',
      },

      // Spacing scale for consistent whitespace
      spacing: {
        '4.5': '1.125rem',
        '13': '3.25rem',
        '15': '3.75rem',
        '18': '4.5rem',
      },

      keyframes: {
        qrFadeIn: { from: { opacity: '0' }, to: { opacity: '1' } },
        qrSheetIn: { from: { transform: 'translateY(100%)' }, to: { transform: 'translateY(0)' } },
        qrPop: { '0%': { transform: 'scale(1)' }, '40%': { transform: 'scale(1.06)' }, '100%': { transform: 'scale(1)' } },
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        fadeOut: {
          '0%': { opacity: '1' },
          '100%': { opacity: '0' },
        },
        slideUp: {
          '0%': { transform: 'translateY(10px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        slideDown: {
          '0%': { transform: 'translateY(-10px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        slideLeft: {
          '0%': { transform: 'translateX(10px)', opacity: '0' },
          '100%': { transform: 'translateX(0)', opacity: '1' },
        },
        slideRight: {
          '0%': { transform: 'translateX(-10px)', opacity: '0' },
          '100%': { transform: 'translateX(0)', opacity: '1' },
        },
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-10px)' },
        },
        pulse: {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.5' },
        },
        scaleIn: {
          '0%': { transform: 'scale(0.95)', opacity: '0' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
      },
      animation: {
        'qr-fade-in': 'qrFadeIn 180ms ease-out',
        'qr-sheet-in': 'qrSheetIn 260ms cubic-bezier(0.2, 0.8, 0.2, 1)',
        'qr-pop': 'qrPop 260ms ease-out',
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        'fade-in': 'fadeIn 0.3s ease-out',
        'fade-out': 'fadeOut 0.3s ease-out',
        'slide-up': 'slideUp 0.3s ease-out',
        'slide-down': 'slideDown 0.3s ease-out',
        'slide-left': 'slideLeft 0.3s ease-out',
        'slide-right': 'slideRight 0.3s ease-out',
        'float': 'float 3s ease-in-out infinite',
        'pulse': 'pulse 2s ease-in-out infinite',
        'scale-in': 'scaleIn 0.2s ease-out',
      },

      // Transition timing
      transitionDuration: {
        '250': '250ms',
        '350': '350ms',
      },

      // Z-index scale
      zIndex: {
        '60': '60',
        '70': '70',
        '80': '80',
        '90': '90',
        '100': '100',
      },
    },
  },
  plugins: [require("tailwindcss-animate"), ({ addBase }) => addBase(looks)],
}
