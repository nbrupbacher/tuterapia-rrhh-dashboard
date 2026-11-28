import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import type { RowDataPacket } from 'mysql2/promise';
import { withMysql } from '@/lib/mysql';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * TEMPORAL. Para encontrar en la base de la plataforma (solo lectura) dónde
 * viven los registros de terapeutas que se aprueban o rechazan en el admin
 * ("Registros terapeutas"), y así sumarlos a Reclutamiento. Borrar cuando
 * esté armada la consulta definitiva.
 *
 * Como app/api/cron/schema, pero con la sesión de quien está logueado en la
 * Matrix (JWT) en vez del CRON_SECRET. Nunca devuelve una fila de datos:
 * - sin `tabla`: nombre de cada tabla, columnas con su tipo y filas aprox.
 * - con `tabla` + `columna`: cuántas filas hay por cada valor de esa columna,
 *   solo si tiene pocos valores distintos (≤ 40) y sin los valores con menos
 *   de 3 filas. Sirve para ver estados (Rechazado, Aprobado…), no para leer
 *   mails ni nombres.
 */

type TablaRow = RowDataPacket & { TABLE_NAME: string; TABLE_ROWS: number | null };
type ColumnaRow = RowDataPacket & { TABLE_NAME: string; COLUMN_NAME: string; COLUMN_TYPE: string; COLUMN_KEY: string };

const IDENT = /^[A-Za-z0-9_]{1,64}$/;

export async function POST(request: Request) {
  let jwt = '';
  let tabla: string | null = null;
  let columna: string | null = null;
  try {
    const body = await request.json();
    jwt = String(body?.jwt ?? '');
    tabla = body?.tabla ? String(body.tabla) : null;
    columna = body?.columna ? String(body.columna) : null;
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
  }
  if (!jwt) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { data: u, error: authErr } = await sb.auth.getUser(jwt);
  if (authErr || !u?.user) return NextResponse.json({ error: 'Sesión inválida' }, { status: 401 });

  try {
    const db = process.env.MYSQL_DATABASE;
    if (tabla && columna) {
      if (!IDENT.test(tabla) || !IDENT.test(columna)) return NextResponse.json({ error: 'Nombre inválido' }, { status: 400 });
      const valores = await withMysql(async (conn) => {
        // Confirmar que existen (y que no se arma SQL con cualquier cosa).
        const [cols] = await conn.query<ColumnaRow[]>(
          `SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
          [db, tabla, columna],
        );
        if (!cols.length) return null;
        const [dist] = await conn.query<(RowDataPacket & { n: number })[]>(
          `SELECT COUNT(DISTINCT \`${columna}\`) AS n FROM \`${tabla}\``,
        );
        if (Number(dist[0]?.n ?? 0) > 40) return { muchos: Number(dist[0]?.n) };
        const [rows] = await conn.query<(RowDataPacket & { v: unknown; n: number })[]>(
          `SELECT \`${columna}\` AS v, COUNT(*) AS n FROM \`${tabla}\` GROUP BY \`${columna}\` HAVING COUNT(*) >= 3 ORDER BY n DESC`,
        );
        return rows.map((r) => ({ valor: r.v === null ? null : String(r.v).slice(0, 60), filas: Number(r.n) }));
      });
      if (valores === null) return NextResponse.json({ error: 'No existe esa tabla o columna' }, { status: 404 });
      return NextResponse.json({ tabla, columna, valores });
    }

    const esquema = await withMysql(async (conn) => {
      const [tablas] = await conn.query<TablaRow[]>(
        `SELECT TABLE_NAME, TABLE_ROWS FROM information_schema.TABLES
          WHERE TABLE_SCHEMA = ? AND TABLE_TYPE IN ('BASE TABLE', 'VIEW') ORDER BY TABLE_NAME`,
        [db],
      );
      const [columnas] = await conn.query<ColumnaRow[]>(
        `SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, COLUMN_KEY FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME, ORDINAL_POSITION`,
        [db],
      );
      const out: Record<string, { filas_aprox: number | null; columnas: string[] }> = {};
      for (const t of tablas) out[t.TABLE_NAME] = { filas_aprox: t.TABLE_ROWS, columnas: [] };
      for (const c of columnas) (out[c.TABLE_NAME] ??= { filas_aprox: null, columnas: [] }).columnas.push(`${c.COLUMN_NAME} ${c.COLUMN_TYPE}${c.COLUMN_KEY ? ` ${c.COLUMN_KEY}` : ''}`);
      return out;
    });
    return NextResponse.json({ tablas: Object.keys(esquema).length, esquema });
  } catch (e) {
    console.error('[talent/plataforma-esquema]', e);
    return NextResponse.json({ error: e instanceof Error ? e.message : 'error' }, { status: 500 });
  }
}
