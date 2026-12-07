import type { Metadata } from 'next';
import { Geist, Newsreader } from 'next/font/google';
import { Shell } from '../src/preview/Shell';
import './globals.css';

const geist = Geist({ subsets: ['latin'], variable: '--font-geist' });
const newsreader = Newsreader({
  subsets: ['latin'],
  style: ['normal', 'italic'],
  axes: ['opsz'],
  variable: '--font-newsreader',
});

export const metadata: Metadata = {
  title: 'Krater: launch a token, fill the krater',
  description: 'Design preview with sample data. Not live and not audited.',
};

// The shell lives in the layout so that moving between pages never remounts it.
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geist.variable} ${newsreader.variable}`}>
      <body className="bg-obsidian text-parchment min-h-screen flex flex-col pb-20 md:pb-0">
        <Shell />
        {children}
      </body>
    </html>
  );
}
