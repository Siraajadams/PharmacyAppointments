
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "PharmacyAppointments South Africa",
    template: "%s | PharmacyAppointments",
  },

  description:
    "Find participating community pharmacies near you offering family planning, immunisations, HIV PrEP and PEP, and HPV screening services across South Africa.",

  applicationName: "PharmacyAppointments",

  keywords: [
    "PharmacyAppointments",
    "South Africa",
    "Community Pharmacy",
    "Pharmacy Clinic",
    "Pharmacy Booking",
    "Family Planning",
    "Contraception",
    "Immunisations",
    "Vaccinations",
    "HIV PrEP",
    "HIV PEP",
    "PIMART",
    "HPV Screening",
    "Healthcare Services",
    "Pharmacy Near Me",
  ],

  authors: [
    {
      name: "PharmacyAppointments South Africa",
    },
  ],

  robots: {
    index: true,
    follow: true,
  },

  openGraph: {
    title: "PharmacyAppointments South Africa",
    description:
      "Healthcare closer to home. Find participating community pharmacy healthcare services within your area.",
    siteName: "PharmacyAppointments",
    locale: "en_ZA",
    type: "website",
  },

  twitter: {
    card: "summary",
    title: "PharmacyAppointments South Africa",
    description:
      "Find community pharmacy healthcare services near you.",
  },

  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#087F73",
  colorScheme: "light",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="en-ZA">
      <body>{children}</body>
    </html>
  );
}
