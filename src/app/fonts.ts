import { Be_Vietnam_Pro, JetBrains_Mono } from 'next/font/google';

export const beVietnamPro = Be_Vietnam_Pro({
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-be-vietnam-pro',
  display: 'swap',
  fallback: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
});

export const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
  fallback: ['Fira Code', 'monospace'],
});
