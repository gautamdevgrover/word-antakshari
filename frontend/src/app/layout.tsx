import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Space_Grotesk } from "next/font/google";
import { PwaHelper } from "../components/PwaHelper";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-space-grotesk",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_ORIGIN || "https://antakshari.gautamdevgrover.online"),
  title: "Word Antakshari — Live Multiplayer English Word-Chain Game",
  description:
    "Fast 11-second turns, live opponent keystrokes, 60s Daily Word Sprint, spectator mode & WordBot Titan. Play free online or challenge your friends!",
  applicationName: "Word Antakshari",
  keywords: [
    "word game",
    "word antakshari",
    "word chain game",
    "multiplayer word game",
    "vocabulary duel",
    "shiritori english",
  ],
  openGraph: {
    type: "website",
    title: "Word Antakshari — Real-Time Word Chain Arena",
    description:
      "11-second turns, live opponent typing, 60s Daily Sprint & AI WordBot Titan. Can you keep the chain alive?",
    siteName: "Word Antakshari",
  },
  twitter: {
    card: "summary_large_image",
    title: "Word Antakshari — Real-Time Word Chain Arena",
    description:
      "11-second turns, live opponent typing, 60s Daily Sprint & WordBot Titan. Play free online!",
  },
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
  themeColor: "#070B0A",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${spaceGrotesk.variable} ${jetbrainsMono.variable}`}>
      <body>
        <PwaHelper />
        {children}
      </body>
    </html>
  );
}
