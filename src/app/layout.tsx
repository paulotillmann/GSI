import type { Metadata } from "next";
import { Urbanist } from "next/font/google";
import "@/styles/tokens.css";
import "@/styles/design-system.css";

const urbanist = Urbanist({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-urbanist",
  display: "swap",
});

export const metadata: Metadata = {
  title: "GSI — Gestão Inteligente",
  description:
    "Plataforma de gestão comercial, operacional e financeira — Fundação SPEC-00.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" data-theme="light" className={urbanist.variable}>
      <body>
        <a className="skip" href="#main">
          Pular para o conteúdo
        </a>
        <div className="app">{children}</div>
      </body>
    </html>
  );
}

