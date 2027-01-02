import type { Metadata } from "next";
import { Atkinson_Hyperlegible_Next, Overpass } from "next/font/google";
import "./globals.css";

/** The Braille Institute made it for people who see less, and that's everybody when the lights go out. Its fallback in daylight.css takes the same room. */
const atkinson = Atkinson_Hyperlegible_Next({
  subsets: ["latin"],
  variable: "--font-atkinson",
  adjustFontFallback: false,
  fallback: ["Atkinson Fallback", "Arial", "sans-serif"],
});

/** Drawn after the letters on American highway signs. Those are made to be read at night, in the light of a lamp. */
const overpass = Overpass({ subsets: ["latin"], variable: "--font-overpass" });

export const metadata: Metadata = {
  title: "Exit B: the way out, from a photo of the evacuation map",
  description: "Snap the evacuation map on the wall. Exit B shows you the way out, and if it’s blocked, another way out.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${atkinson.variable} ${overpass.variable}`}>
      <body>{children}</body>
    </html>
  );
}
