import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SilencoreX AI Reel Studio",
  description: "Plan cinematic short-form videos with SilencoreX."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
