import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { AppProviders } from '@/components/providers';

import { beVietnamPro, jetbrainsMono } from './fonts';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'NextTurn — Quản lý hàng đợi & Đặt lịch hẹn',
    template: '%s — NextTurn',
  },
  description: 'Cổng quản lý hàng đợi và đặt lịch hẹn đa cơ sở NextTurn.',
};

interface RootLayoutProps {
  children: ReactNode;
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html lang="vi" className={`${beVietnamPro.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen bg-nt-paper font-sans text-nt-ink antialiased">
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
