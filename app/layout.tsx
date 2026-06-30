import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "CSV Whisperer",
  description: "Chat with your CSV data using AI — runs entirely in your browser",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full" suppressHydrationWarning>
      <body className={`${inter.className} h-full bg-gray-950 text-gray-100`} suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
