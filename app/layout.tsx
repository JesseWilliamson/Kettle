import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/newsreader/index.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Learnbetter",
  description: "Learn by answering questions, over a graph of what you know.",
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#1c1c1c",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  // The page's script sets the saved theme before React starts.
  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
