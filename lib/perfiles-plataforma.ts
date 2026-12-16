import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * `perfiles_plataforma`: número de perfil, país, nombre y mail de cada
 * psicólogo/a de la plataforma. Nada más (supabase/aplicadas/2026-11-28_perfiles_plataforma.sql).
 *
 * Se llena de dos lados:
 * - el export "terapeutas" que se sube a mano (app/api/talent/perfiles-plataforma):
 *   todos los perfiles que hubo, activos e inactivos;
 * - el sync diario del vivo (app/api/cron/en-vivo): los activos de hoy. Así un
 *   alta nueva tiene nombre y mail en la Matrix al día siguiente, sin esperar
 *   el export.
 */

export type PerfilFila = { id: string; pais: 'AR' | 'UY'; nombre: string; email: string | null };

// La plataforma guarda algunos nombres con entidades HTML ("Anah&iacute;").
export function sinEntidades(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&([aeiouAEIOU])(acute|grave|uml|circ);/g, (_, l: string, t: string) =>
      (l + { acute: '́', grave: '̀', uml: '̈', circ: '̂' }[t]).normalize('NFC'),
    )
    .replace(/&([nN])tilde;/g, (_, l: string) => (l === 'n' ? 'ñ' : 'Ñ'))
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

/** Fila lista para guardar, o null si le falta número, país o nombre. */
export function perfilFila(id: unknown, pais: unknown, nombre: unknown, email: unknown): PerfilFila | null {
  const i = String(id ?? '').trim();
  const p = pais === 'AR' || pais === 'UY' ? pais : null;
  const n = sinEntidades(String(nombre ?? '').replace(/\s+/g, ' ').trim()).slice(0, 200);
  const e = String(email ?? '').trim().toLowerCase().slice(0, 200);
  if (!/^\d+$/.test(i) || !p || !n) return null;
  return { id: i, pais: p, nombre: n, email: e.includes('@') ? e : null };
}

/** Alta o actualización por número de perfil: no duplica. */
export async function guardarPerfiles(sb: SupabaseClient, filas: PerfilFila[]): Promise<void> {
  for (let i = 0; i < filas.length; i += 1000) {
    const { error } = await sb.from('perfiles_plataforma').upsert(filas.slice(i, i + 1000), { onConflict: 'id' });
    if (error) throw new Error(error.message);
  }
}
