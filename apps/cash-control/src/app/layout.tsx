import type { Metadata } from "next";
import { Geist_Mono, Manrope } from "next/font/google";
import "./globals.css";
import { FinancialAlertsProvider } from "@/components/bank-alerts/FinancialAlertsContext";
import { BusinessFundsProvider } from "@/components/business-funds/BusinessFundsContext";
import { CommissionRulesProvider } from "@/components/commissions/CommissionRulesContext";
import { ReceiptPreferencesProvider } from "@/components/receipts/ReceiptPreferencesContext";
import { MockSessionProvider } from "@/components/session/MockSessionContext";
import { SettingsProvider } from "@/components/settings/SettingsContext";
import { NotificationProvider } from "@/components/shared/NotificationProvider";
import { ShiftProvider } from "@/components/shifts/ShiftContext";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import { TerminalSessionProvider } from "@/features/session/TerminalSessionContext";

const manrope = Manrope({
  variable: "--font-manrope",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Control de caja",
    template: "%s | Control de caja",
  },
  description:
    "Sistema para el control de depósitos, retiros y operaciones de caja.",
};

const THEME_INIT_SCRIPT = `(function(){try{var k="cash-control:theme";var s=localStorage.getItem(k);var d=s==="dark"||(s!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;if(d){r.classList.add("dark");r.style.colorScheme="dark";}else{r.classList.remove("dark");r.style.colorScheme="light";}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es-MX"
      suppressHydrationWarning
      className={`${manrope.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: inline theme bootstrap prevents FOUC */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="h-full" suppressHydrationWarning>
        <ThemeProvider>
          <MockSessionProvider>
            <TerminalSessionProvider>
              <CommissionRulesProvider>
                <ShiftProvider>
                  <BusinessFundsProvider>
                    <FinancialAlertsProvider>
                      <ReceiptPreferencesProvider>
                        <SettingsProvider>
                          <NotificationProvider>
                            {children}
                          </NotificationProvider>
                        </SettingsProvider>
                      </ReceiptPreferencesProvider>
                    </FinancialAlertsProvider>
                  </BusinessFundsProvider>
                </ShiftProvider>
              </CommissionRulesProvider>
            </TerminalSessionProvider>
          </MockSessionProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
