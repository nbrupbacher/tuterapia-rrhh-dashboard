'use client';

import { useEffect, useState } from 'react';

/**
 * Oscuro / claro, arriba a la derecha de toda la Matrix. Lo elige cada
 * persona y queda guardado en su navegador. El tema se aplica antes de que se
 * pinte la página (script en app/layout.tsx), así no hay un parpadeo oscuro al
 * entrar con el claro elegido. Los colores de cada tema están en
 * app/globals.css.
 */
export const CLAVE_TEMA = 'matrix-tema';

export function TemaToggle() {
  const [claro, setClaro] = useState(false);

  useEffect(() => {
    setClaro(document.documentElement.dataset.tema === 'claro');
  }, []);

  function cambiar() {
    const nuevo = !claro;
    setClaro(nuevo);
    if (nuevo) document.documentElement.dataset.tema = 'claro';
    else delete document.documentElement.dataset.tema;
    try {
      localStorage.setItem(CLAVE_TEMA, nuevo ? 'claro' : 'oscuro');
    } catch {
      // Sin almacenamiento (ventana privada): vale para esta visita.
    }
  }

  return (
    <button
      type="button"
      className="tema-btn"
      onClick={cambiar}
      aria-pressed={claro}
      title={claro ? 'Pasar a fondo oscuro' : 'Pasar a fondo claro'}
    >
      {claro ? '☾ Oscuro' : '☀ Claro'}
    </button>
  );
}
