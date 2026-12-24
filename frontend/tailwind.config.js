/**
 * The panel's design language ("Salon", chosen 2026-12-24): the light, warm
 * room of the 3D venue. One ink, one button colour, three signal colours.
 *
 * Tailwind's stock hues are folded into these scales on purpose. A screen that
 * says `blue-600` or `gray-500` still lands inside the palette, so nothing can
 * drift back to a rainbow of button and badge colours.
 */
// Aubergine ink on warm paper: every neutral.
const ink = {
  50: '#faf6f4', 100: '#f3ece9', 200: '#e6dcd7', 300: '#d2c4be', 400: '#8f7c84',
  500: '#6b5561', 600: '#5a4551', 700: '#45303d', 800: '#371f30', 900: '#2c1226', 950: '#1c0a18',
};
// The one colour that says "press me".
const orange = {
  50: '#fff4ec', 100: '#ffe6d3', 200: '#ffd0ae', 300: '#ffb07a', 400: '#f9853f',
  500: '#e2571a', 600: '#d4490a', 700: '#b53c05', 800: '#8f3009', 900: '#73290d', 950: '#3e1204',
};
// Information, links, a guest calling, switches that are on.
const petrol = {
  50: '#eef8f8', 100: '#d6eeee', 200: '#aedcdc', 300: '#7ac3c3', 400: '#3fa3a3',
  500: '#178888', 600: '#0f7c7c', 700: '#0c6464', 800: '#0c5458', 900: '#0b4347', 950: '#062a2d',
};
// The bill has been asked for.
const cherry = {
  50: '#fdf1f6', 100: '#fbdfea', 200: '#f6bfd5', 300: '#ee92b6', 400: '#df5a8e',
  500: '#cb3270', 600: '#b81f5b', 700: '#981649', 800: '#7d153e', 900: '#691636', 950: '#3f0a1f',
};
// Something waits for a yes.
const sun = {
  50: '#fff9e5', 100: '#ffedb3', 200: '#ffe085', 300: '#ffd23f', 400: '#fbbf1e',
  500: '#e9a30b', 600: '#b97706', 700: '#8f5906', 800: '#74480c', 900: '#613c0f', 950: '#381f04',
};
// Free, paid, up.
const leaf = {
  50: '#effaf4', 100: '#d7f2e3', 200: '#b0e4c9', 300: '#7acca6', 400: '#3fae80',
  500: '#1c9266', 600: '#0f7c57', 700: '#0b6b52', 800: '#0a5543', 900: '#094638', 950: '#04271f',
};
// Broken, deleted, late.
const brick = {
  50: '#fff1f0', 100: '#ffe0dd', 200: '#ffc6c1', 300: '#ff9d95', 400: '#f7675c',
  500: '#de3b30', 600: '#c42a20', 700: '#a3211a', 800: '#871f19', 900: '#70201b', 950: '#3d0c09',
};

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

        // Primary - the button orange of the landing page
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
          hover: "hsl(var(--primary-hover))",
          ...orange,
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
        orange,
        blue: petrol, sky: petrol, cyan: petrol, teal: petrol, indigo: petrol,
        pink: cherry, rose: cherry, purple: cherry, violet: cherry, fuchsia: cherry,
        amber: sun, yellow: sun,
        green: leaf, emerald: leaf, lime: leaf,
        red: brick,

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

      // Light from above in a warm room: brown shadows, never grey.
      boxShadow: {
        'xs': '0 1px 1px #5a2f3a14',
        'sm': '0 1px 1px #5a2f3a14, 0 4px 10px -6px #5a2f3a33',
        'DEFAULT': '0 1px 1px #5a2f3a14, 0 6px 14px -6px #5a2f3a40',
        'md': '0 1px 1px #5a2f3a14, 0 8px 18px -8px #5a2f3a4d',
        'lg': '0 1px 1px #5a2f3a14, 0 6px 14px -6px #5a2f3a30, 0 26px 44px -22px #5a2f3a66',
        'xl': '0 2px 2px #5a2f3a14, 0 12px 24px -10px #5a2f3a40, 0 34px 56px -24px #5a2f3a80',
        '2xl': '0 2px 2px #5a2f3a1a, 0 40px 80px -24px #2c122680',
        // A card resting on the ground.
        'card': '0 1px 1px #5a2f3a14, 0 6px 14px -6px #5a2f3a30, 0 26px 44px -22px #5a2f3a66',
      },

      // Border radius scale
      borderRadius: {
        'sm': '0.5rem',
        'DEFAULT': '0.625rem',
        'md': '0.75rem',
        'lg': '0.875rem',
        'xl': '1.25rem',
        '2xl': '1.75rem',
        '3xl': '2rem',
      },

      // Nothing on a till or a phone in a kitchen is smaller than 14px.
      fontSize: {
        'xs': ['0.875rem', { lineHeight: '1.25rem' }],
        'sm': ['0.9375rem', { lineHeight: '1.375rem' }],
      },

      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        heading: ['Gabarito', 'Inter', 'system-ui', 'sans-serif'],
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
  plugins: [require("tailwindcss-animate")],
}
