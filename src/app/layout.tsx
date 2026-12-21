import type { Metadata } from 'next';
import './globals.scss';

export const metadata: Metadata = {
  title: 'CoverWell HK',
  description: 'One good thing for your health today, and answers from your own medical policy.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-carbon-theme="g10">
      <body>{children}</body>
    </html>
  );
}
