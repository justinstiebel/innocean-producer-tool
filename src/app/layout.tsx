import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "INNOCEAN Production",
  description: "One source of truth for INNOCEAN production jobs.",
  robots: { index: false, follow: false },
};

// Every page reads the signed-in session, so pages render per request.
export const instant = false;

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
