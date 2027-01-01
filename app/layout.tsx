import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Exit B: the way out, from a photo of the evacuation map",
  description: "Snap the evacuation map on the wall. Exit B shows you the way out, and another one when it’s blocked.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
