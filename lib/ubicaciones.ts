/**
 * Ubicación y modalidad de cada terapeuta, de la base de la plataforma
 * (app/api/talent/ubicaciones). Sirve para ver y filtrar en la Matrix: "quién
 * atiende presencial en Palermo", "quién es solo online".
 */

export type Modalidad = 'online' | 'presencial' | 'ambas';

export type Ubicacion = {
  modalidad: Modalidad | null;
  // "Provincia / Barrio" (o solo la provincia o departamento si no eligió zona).
  zonas: string[];
};

/** Sin tildes ni mayúsculas, para que "palermo" encuentre "Palermo". */
export function normalizarTexto(s: string | null | undefined): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

export const TEXTO_MODALIDAD: Record<Modalidad, string> = {
  online: 'Solo online',
  presencial: 'Solo presencial',
  ambas: 'Online y presencial',
};

/**
 * Filtro de modalidad: "presencial" incluye a quien hace las dos (lo que se
 * busca es quién puede atender presencial); "online" es solo online.
 */
export function cumpleModalidad(m: Modalidad | null | undefined, filtro: string): boolean {
  if (!filtro) return true;
  if (filtro === 'presencial') return m === 'presencial' || m === 'ambas';
  if (filtro === 'online') return m === 'online';
  return m === filtro;
}

export function textoUbicacion(u: Ubicacion | undefined): string {
  if (!u) return '';
  const zonas = u.zonas.join(' · ');
  if (u.modalidad === 'online') return zonas ? `Online · ${zonas}` : 'Solo online';
  return zonas;
}
