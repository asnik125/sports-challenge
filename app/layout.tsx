import "./globals.css";
import type { Metadata } from "next";
import { AuthProvider } from "@/components/AuthProvider";
import { AdminModeProvider } from "@/components/AdminModeProvider";
import { Nav } from "@/components/Nav";
import { AppFooter } from "@/components/AppFooter";
import { Analytics } from "@vercel/analytics/next";

export const metadata: Metadata = {
  title: "Sports Challenge",
  description: "Multi-sport office pick'em game",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          <AdminModeProvider>
            <Nav />
            <main className="shell">{children}</main>
            <AppFooter />
          </AdminModeProvider>
        </AuthProvider>
        <Analytics />
      </body>
    </html>
  );
}
