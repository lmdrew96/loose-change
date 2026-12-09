import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible } from "next/font/google";
import localFont from "next/font/local";
import { ClerkProvider } from "@clerk/nextjs";
import { ConvexClientProvider } from "@/components/ConvexClientProvider";
import { ServiceWorkerRegistration } from "@/components/ServiceWorkerRegistration";
import { InstallPrompt } from "@/components/InstallPrompt";
import { OfflineSyncBootstrap } from "@/components/OfflineSyncBootstrap";
import { OfflineNotice } from "@/components/OfflineNotice";
import { ToastProvider } from "@/components/Toast";
import { LayoutAppNav } from "@/components/AppNav";
import { THEME_BOOT_SCRIPT } from "@/lib/themeBoot";
import "./globals.css";

// Everything you read and tap.
const atkinson = Atkinson_Hyperlegible({
  variable: "--font-atkinson",
  subsets: ["latin"],
  weight: ["400", "700"],
  style: ["normal", "italic"],
});

// Wordmark and headings.
const franklin = localFont({
  src: "../../public/fonts/BenjaminFranklin-qZn5.ttf",
  variable: "--font-franklin",
  weight: "400",
  style: "normal",
  display: "swap",
});

// The coin counter only (Sort tab badge, "N in the jar").
const atari = localFont({
  src: "../../public/fonts/AtariClassic-gry3.ttf",
  variable: "--font-atari",
  weight: "400",
  style: "normal",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Loose Change",
  description: "Frictionless voice/text capture for stray thoughts.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Loose Change",
  },
};

export const viewport: Viewport = {
  // The page colour of each palette, so the browser chrome matches.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5ede1" },
    { media: "(prefers-color-scheme: dark)", color: "#1a2226" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <ClerkProvider>
      <html
        lang="en"
        className={`${atkinson.variable} ${franklin.variable} ${atari.variable} h-full antialiased`}
        // The boot script sets data-theme before React hydrates.
        suppressHydrationWarning
      >
        <head>
          <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
        </head>
        <body className="min-h-full flex flex-col">
          <ConvexClientProvider>
            <ToastProvider>
              <OfflineNotice />
              {children}
              <LayoutAppNav />
              <OfflineSyncBootstrap />
            </ToastProvider>
          </ConvexClientProvider>
          <ServiceWorkerRegistration />
          <InstallPrompt />
        </body>
      </html>
    </ClerkProvider>
  );
}
