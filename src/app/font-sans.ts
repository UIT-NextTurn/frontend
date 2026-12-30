import { Be_Vietnam_Pro } from 'next/font/google';

export const beVietnamPro = Be_Vietnam_Pro({
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-be-vietnam-pro',
  display: 'swap',
  fallback: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
});
