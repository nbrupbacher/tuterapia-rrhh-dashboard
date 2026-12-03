'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { getSupabase } from '@/lib/supabase';

/**
 * Fantasmeos vigentes (sin fecha de cierre), por id de terapeuta → fecha de
 * inicio 'YYYY-MM-DD'. Las tablas de la Matrix y de En vivo muestran el nombre
 * de esos psicólogos/as en gris, con "Fantasmeado desde dd/mm" al pasar el
 * mouse (pedido de Talent, 2026-12-03). Es solo visual: si la lectura falla,
 * los nombres se ven como siempre.
 */
export function useFantasmeados(): Record<string, string> {
  const [mapa, setMapa] = useState<Record<string, string>>({});
  useEffect(() => {
    let vivo = true;
    getSupabase()
      .from('fantasmeos')
      .select('therapist_id,desde')
      .is('hasta', null)
      .then(({ data }) => {
        if (!vivo || !data) return;
        const m: Record<string, string> = {};
        for (const f of data as { therapist_id: string; desde: string }[]) {
          if (!m[f.therapist_id] || f.desde > m[f.therapist_id]) m[f.therapist_id] = f.desde;
        }
        setMapa(m);
      });
    return () => {
      vivo = false;
    };
  }, []);
  return mapa;
}

/** Estilo del nombre: gris si está fantasmeado. */
export function estiloNombre(desde: string | undefined): CSSProperties | undefined {
  return desde ? { color: 'var(--t3)' } : undefined;
}

/** Texto al pasar el mouse sobre el nombre; suma el que ya tuviera la celda. */
export function tituloNombre(desde: string | undefined, otro?: string): string | undefined {
  const f = desde ? `Fantasmeado desde ${desde.slice(8, 10)}/${desde.slice(5, 7)}` : '';
  return [f, otro].filter(Boolean).join(' · ') || undefined;
}
