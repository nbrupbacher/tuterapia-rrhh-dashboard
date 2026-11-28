import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Tu Terapia · RRHH Dashboard',
  description: 'Dashboard de performance de terapeutas',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: el script de abajo pone data-tema antes de
    // que React hidrate, a propósito.
    <html lang="es" suppressHydrationWarning>
      <head>
        {/* Tema elegido (components/TemaToggle.tsx), antes de pintar: sin
            esto, quien eligió claro ve un instante el oscuro al entrar. */}
        <script
          dangerouslySetInnerHTML={{
            __html: "try{if(localStorage.getItem('matrix-tema')==='claro')document.documentElement.dataset.tema='claro'}catch(e){}",
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
