import { config } from '../lib/config';
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang={config.lang}>
      <body>{children}</body>
    </html>
  );
}
