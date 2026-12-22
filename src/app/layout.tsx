import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/inter';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import './globals.css';
import { ToastProvider } from '@/components/toast';
import { PwaRegister } from '@/components/pwa';

export const metadata: Metadata = {
  title: { default: 'Seifo CRM', template: '%s · Seifo CRM' },
  description: 'Seif Mohamed’s CRM and AI agent system.',
  robots: { index: false, follow: false },
  icons: { icon: '/favicon.png', apple: '/icons/apple-touch-icon.png' },
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Seifo CRM', statusBarStyle: 'black-translucent' },
};
export const viewport: Viewport = { themeColor: '#050505', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-bg font-sans text-white antialiased">
        <ToastProvider>{children}</ToastProvider>
        <PwaRegister />
      </body>
    </html>
  );
}
