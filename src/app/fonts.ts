import { JetBrains_Mono } from 'next/font/google';

export { beVietnamPro } from './font-sans';

export const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin', 'vietnamese'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
  fallback: ['Fira Code', 'monospace'],
});
