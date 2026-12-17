import type { Metadata } from "next";
import { fontVariables } from "@/lib/fonts";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import "./globals.css";

const title = "AppShots: designed App Store and Google Play screenshots from one command";
const description =
  "Free, open-source CLI, agent skill and browser studio that turn raw app captures into store screenshots with real art direction, at exact store sizes. No browser, no API key, no account.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: title, template: `%s · ${SITE_NAME}` },
  description,
  alternates: { canonical: "/" },
  // Share images come from app/opengraph-image.jpg and app/twitter-image.jpg.
  openGraph: { type: "website", siteName: SITE_NAME, url: "/", title, description },
  twitter: { card: "summary_large_image", title, description },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${fontVariables} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
