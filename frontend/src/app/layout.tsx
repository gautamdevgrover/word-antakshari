import type { Metadata, Viewport } from "next";
import { PwaHelper } from "../components/PwaHelper";
import "./globals.css";

export const metadata: Metadata = {
  title: "Word Antakshari",
  description: "A word-chain game for two, wherever you are.",
  applicationName: "Word Antakshari",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Word Antakshari",
  },
  icons: {
    icon: [
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#000000",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <PwaHelper />
        {children}
      </body>
    </html>
  );
}
