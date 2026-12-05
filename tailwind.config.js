/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{vue,js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      // short: windows under 820px tall (the 700px minimum), so the menu fits without scrolling.
      screens: { short: { raw: '(max-height: 820px)' } },
      colors: {
        primary: {
          50: 'rgb(var(--primary-50) / <alpha-value>)',
          100: 'rgb(var(--primary-100) / <alpha-value>)',
          200: 'rgb(var(--primary-200) / <alpha-value>)',
          300: 'rgb(var(--primary-300) / <alpha-value>)',
          400: 'rgb(var(--primary-400) / <alpha-value>)',
          500: 'rgb(var(--primary-500) / <alpha-value>)',
          600: 'rgb(var(--primary-600) / <alpha-value>)',
          700: 'rgb(var(--primary-700) / <alpha-value>)',
          800: 'rgb(var(--primary-800) / <alpha-value>)',
          900: 'rgb(var(--primary-900) / <alpha-value>)',
        },
        background: {
          main: 'rgb(var(--bg-main) / <alpha-value>)',
          secondary: 'rgb(var(--bg-secondary) / <alpha-value>)',
          tertiary: 'rgb(var(--bg-tertiary) / <alpha-value>)',
        },
        foreground: {
          DEFAULT: 'rgb(var(--fg-default) / <alpha-value>)',
          muted: 'rgb(var(--fg-muted) / <alpha-value>)',
        },
        // Garimpo surface tokens: hairlines and hover fills that follow
        // light/dark mode instead of assuming a dark background.
        line: {
          DEFAULT: 'rgb(var(--line) / <alpha-value>)',
          strong: 'rgb(var(--line-strong) / <alpha-value>)',
        },
        hover: 'rgb(var(--hover) / <alpha-value>)',
        surface: 'rgb(var(--surface) / <alpha-value>)',
        // Channel Q — the Qobuz accent. Fixed brand cyan (the DM/RM logo's
        // cursor block), deliberately NOT theme-adaptive: Qobuz-sourced UI is
        // marked in this color on every theme, like the brand mark itself.
        qobuz: {
          400: '#7BD3E2',
          500: '#59C2D6',
          600: '#3FA9BE',
        },
        // Deezer accent — purple-magenta from Deezer's brand family. Pairs with
        // the Qobuz cyan so the source chips (D / Q) read as distinct at a glance.
        // Fixed across themes, same as the Qobuz mark.
        deezer: {
          400: '#C084FC',
          500: '#A238FF',
          600: '#8B2FD9',
        }
      },
      fontFamily: {
        sans: ['IBM Plex Sans', 'system-ui', 'sans-serif'],
        mono: ['IBM Plex Mono', 'ui-monospace', 'monospace'],
        display: ['Doto', 'IBM Plex Mono', 'monospace'],
      },
      borderRadius: {
        card: '16px',
      }
    },
  },
  plugins: [],
}
