import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "#FAF9F6",
        ivory: "#FAF9F6",
        card: "#FFFFFF",
        surface: "#FFFFFF",
        ink: "#111827",
        muted: "#6B7280",
        slate2: "#6B7280",
        line: "#E5E7EB",
        hairline: "#E5E7EB",
        accent: "#C2410C",
        emeraldtone: "#059669",
        amberx: "#D97706",
        crimsonx: "#DC2626",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
    },
  },
  plugins: [],
};
export default config;
