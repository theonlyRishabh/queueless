import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Providers } from '@/components/providers';

const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: {
    default: 'QueueLess - Virtual queues for modern businesses',
    template: '%s | QueueLess',
  },
  description:
    'QueueLess replaces waiting lines with QR check-in, live token tracking, smart wait estimates and staff-friendly queue controls.',
  keywords: ['virtual queue', 'queue management', 'token system', 'clinic queue', 'QR check-in'],
  openGraph: {
    title: 'QueueLess - Virtual queues for modern businesses',
    description: 'Let customers join by QR, wait anywhere and arrive right on time.',
    url: appUrl,
    siteName: 'QueueLess',
    type: 'website',
  },
};

export const viewport: Viewport = {
  themeColor: '#635BFF',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
