import type { Metadata } from "next";
import {
  DM_Sans,
  Inter,
  Plus_Jakarta_Sans,
  Urbanist,
} from "next/font/google";
import "@/styles/tokens.css";
import "@/styles/design-system.css";

const urbanist = Urbanist({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-urbanist",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap",
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-plus-jakarta-sans",
  display: "swap",
});

const dmSans = DM_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-dm-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "GSI — Gestão Inteligente",
  description:
    "Plataforma de gestão comercial, operacional e financeira.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="pt-BR"
      data-theme="light"
      data-font="urbanist"
      className={`${urbanist.variable} ${inter.variable} ${plusJakartaSans.variable} ${dmSans.variable}`}
    >
      <body>
        <a className="skip" href="#main">
          Pular para o conteúdo
        </a>
        <div className="app">{children}</div>
      </body>
    </html>
  );
}

