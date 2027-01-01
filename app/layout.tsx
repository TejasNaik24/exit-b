import type { Metadata } from "next";
import { Atkinson_Hyperlegible_Next } from "next/font/google";
import "./globals.css";

/** The Braille Institute made it for people who see less, and that's everybody when the lights go out. Its fallback in daylight.css takes the same room. */
const atkinson = Atkinson_Hyperlegible_Next({
  subsets: ["latin"],
  variable: "--font-atkinson",
  adjustFontFallback: false,
  fallback: ["Atkinson Fallback", "Arial", "sans-serif"],
});

export const metadata: Metadata = {
  title: "Exit B: the way out, from a photo of the evacuation map",
  description: "Snap the evacuation map on the wall. Exit B shows you the way out, and if it’s blocked, another way out.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={atkinson.variable}>
      <body>{children}</body>
    </html>
  );
}
