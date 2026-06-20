import type { Metadata, Viewport } from "next";
import { Outfit } from "next/font/google";
import "./globals.css";
import QueryProvider from "@/providers/QueryProvider";
import { AuthProvider } from "@/providers/AuthProvider";
import { Toaster } from "@/components/ui/sonner";

const outfit = Outfit({
  variable: "--font-sans",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700", "800"],
});

export const viewport: Viewport = {
  themeColor: "#0F172A",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export const metadata: Metadata = {
  title: "SoulChat | Tu espacio seguro, juntos 💖",
  description: "SoulChat es un chat privado y seguro diseñado exclusivamente para parejas en tiempo real.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "SoulChat",
  },
  formatDetection: {
    telephone: false,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className={`${outfit.variable} font-sans h-full bg-[#0F172A]`}>
      <body suppressHydrationWarning className="h-full text-white antialiased flex flex-col min-h-screen overflow-x-hidden selection:bg-violet-500 selection:text-white">
        <QueryProvider>
          <AuthProvider>
            <main className="flex-1 flex flex-col min-h-screen overflow-hidden">
              {children}
            </main>
            <Toaster richColors closeButton theme="dark" position="top-center" />
          </AuthProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
