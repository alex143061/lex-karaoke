import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'lex-karaoke | Local Karaoke',
  description: 'A shared karaoke queue for your room, powered by your local network.',
  icons: [
    { rel: 'icon', type: 'image/svg+xml', url: '/favicon.svg' },
  ],
  appleWebApp: { capable: true, title: 'lex-karaoke', statusBarStyle: 'black-translucent' },
  // YouTube embeds refuse to play (error 153) if the page's address isn't sent as the referrer.
  referrer: 'strict-origin-when-cross-origin',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0d1515',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
