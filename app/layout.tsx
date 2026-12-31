import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "PDF Editor",
  description: "Upload, annotate, and export PDF/DOCX files",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
