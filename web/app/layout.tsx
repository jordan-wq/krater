import type { Metadata } from 'next';
import { Geist, Newsreader } from 'next/font/google';
import { Shell } from '../src/ui/Shell';
import './globals.css';
import './home.css';

const geist = Geist({ subsets: ['latin'], variable: '--font-geist' });
const newsreader = Newsreader({
  subsets: ['latin'],
  style: ['normal', 'italic'],
  axes: ['opsz'],
  variable: '--font-newsreader',
});

export const metadata: Metadata = {
  title: 'Krater: basket tokens on Elysium',
  description: 'Preview of Krater: what Montra baskets on Elysium hold, their prices and their history. Not audited. Examples marked Sample are made up.',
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
