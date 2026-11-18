import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '8 de Abril | Gestão Capitular',
  description: 'Sistema privado do Capítulo 8 de Abril nº 954',
  robots: { index: false, follow: false },
  icons: {
    icon: {url:'/brand/icone-capitulo-8-de-abril.png',type:'image/png',sizes:'64x64'},
    apple: {url:'/brand/icone-apple.png',sizes:'180x180'}
  }
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}
