import "@fontsource-variable/inter";
import "./style.css";
import "./motion.css";
import "./showcase.css";
import type { Metadata } from "next";
export const metadata: Metadata = {
  title: "VitalSync · Monitoramento",
  description: "Telemetria e alertas de wearables em tempo real.",
  icons: { icon: (process.env.NEXT_PUBLIC_BASE_PATH || "") + "/mark.svg" },
  robots: { index: false, follow: false },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className="dark">
      <body>{children}</body>
    </html>
  );
}
