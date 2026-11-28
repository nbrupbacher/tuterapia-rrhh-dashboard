import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import type { RowDataPacket } from 'mysql2/promise';
import { withMysql } from '@/lib/mysql';
import type { Modalidad, Ubicacion } from '@/lib/ubicaciones';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Ubicación (zonas donde atiende presencial) y modalidad de cada terapeuta de
 * AR y UY, leído de la base de la plataforma (solo lectura). La Matrix lo usa
 * para mostrarlo y filtrar por ubicación y modalidad.
 *
 * Con el JWT de quien está logueado (como la carga del CSV). Se lee en vivo y
 * no se guarda: así está siempre igual que en la plataforma.
 *
 * Zonas: `zonas_terapeutas` (una fila por zona elegida) → `zonas` (barrio) y
 * `departamentos` (provincia o departamento). Ver docs/plataforma-base.md.
 */

type Fila = RowDataPacket & { id: number; modalidad: string | null; zonas: string | null };

export async function POST(request: Request) {
  let jwt = '';
  try {
    jwt = String((await request.json())?.jwt ?? '');
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
  }
  if (!jwt) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { data: u, error: authErr } = await sb.auth.getUser(jwt);
  if (authErr || !u?.user) return NextResponse.json({ error: 'Sesión inválida' }, { status: 401 });

  try {
    const filas = await withMysql(async (conn) => {
      // GROUP_CONCAT corta en 1024 caracteres por defecto: alcanza de sobra
      // para las zonas de una persona, pero se sube por las dudas.
      await conn.query('SET SESSION group_concat_max_len = 8192');
      const [rows] = await conn.query<Fila[]>(
        `SELECT t.id_login AS id, t.tipo_atencion AS modalidad,
                GROUP_CONCAT(DISTINCT
                  CASE
                    WHEN z.nombreZona IS NOT NULL AND d.nombreDep IS NOT NULL THEN CONCAT(d.nombreDep, ' / ', z.nombreZona)
                    ELSE COALESCE(z.nombreZona, d.nombreDep)
                  END
                  ORDER BY d.nombreDep, z.nombreZona SEPARATOR '|') AS zonas
           FROM terapeutas t
           JOIN login l ON l.id = t.id_login AND l.tipo = 2 AND l.paisDominio IN ('AR', 'UY')
           LEFT JOIN zonas_terapeutas zt ON zt.idTerapeuta = t.id_login
           LEFT JOIN zonas z ON z.idZona = zt.idZona
           LEFT JOIN departamentos d ON d.idDepartamento = COALESCE(zt.idDepartamento, z.idDepartamento)
          GROUP BY t.id_login, t.tipo_atencion`,
      );
      return rows;
    });

    const porId: Record<string, Ubicacion> = {};
    for (const f of filas) {
      const m = f.modalidad === 'online' || f.modalidad === 'presencial' || f.modalidad === 'ambas' ? (f.modalidad as Modalidad) : null;
      porId[String(f.id)] = { modalidad: m, zonas: f.zonas ? f.zonas.split('|').filter(Boolean) : [] };
    }
    return NextResponse.json({ porId });
  } catch (e) {
    console.error('[talent/ubicaciones]', e);
    return NextResponse.json({ error: e instanceof Error ? e.message : 'error' }, { status: 500 });
  }
}
