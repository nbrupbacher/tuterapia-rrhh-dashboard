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
 * - con `diagnostico: 'registros'`: conteos fijos (solo números) de cómo se
 *   relacionan los registros de la web con las cuentas y los perfiles, para
 *   encontrar de dónde sale pendiente / aprobado / rechazado. Sin Chile.
 */

const DIAGNOSTICO_REGISTROS: Record<string, string> = {
  // ¿El número de registro es el mismo número de cuenta?
  registro_vs_cuenta: `
    SELECT r.paisDominio AS pais, COUNT(*) AS registros,
           SUM(l.id IS NOT NULL) AS mismo_id_en_login,
           SUM(l.id IS NOT NULL AND l.tipo = 2) AS mismo_id_login_terapeuta,
           SUM(t.id_login IS NOT NULL) AS mismo_id_en_terapeutas
      FROM terapeuta_registros r
      LEFT JOIN login l ON l.id = r.idTRegistro
      LEFT JOIN terapeutas t ON t.id_login = r.idTRegistro
     WHERE r.paisDominio IN ('AR', 'UY')
     GROUP BY r.paisDominio`,
  // ¿Los registros aprobados terminan como perfil? Por documento y por nombre.
  registro_a_perfil: `
    SELECT r.paisDominio AS pais,
           SUM(EXISTS (SELECT 1 FROM terapeutas t WHERE r.rut <> '' AND t.rut = r.rut)) AS mismo_doc,
           SUM(EXISTS (SELECT 1 FROM terapeutas t WHERE LOWER(TRIM(t.nombre)) = LOWER(TRIM(r.nombre))
                                                  AND LOWER(TRIM(t.apellido)) = LOWER(TRIM(r.apellido)))) AS mismo_nombre,
           SUM(r.rut IS NULL OR r.rut = '') AS sin_doc
      FROM terapeuta_registros r
     WHERE r.paisDominio IN ('AR', 'UY')
     GROUP BY r.paisDominio`,
  // De los que terminaron como perfil (mismo nombre), cuenta activa o no.
  perfil_activo: `
    SELECT r.paisDominio AS pais, l.active, COUNT(DISTINCT r.idTRegistro) AS registros
      FROM terapeuta_registros r
      JOIN terapeutas t ON LOWER(TRIM(t.nombre)) = LOWER(TRIM(r.nombre)) AND LOWER(TRIM(t.apellido)) = LOWER(TRIM(r.apellido))
      JOIN login l ON l.id = t.id_login
     WHERE r.paisDominio IN ('AR', 'UY')
     GROUP BY r.paisDominio, l.active`,
  registros_por_anio: `
    SELECT YEAR(creacion) AS anio, paisDominio AS pais, COUNT(*) AS registros,
           SUM(modificacion > creacion + INTERVAL 1 HOUR) AS modificados_despues
      FROM terapeuta_registros WHERE paisDominio IN ('AR', 'UY')
     GROUP BY YEAR(creacion), paisDominio ORDER BY anio`,
  // Cuentas de terapeuta: activa / inactiva y flags del perfil.
  cuentas_terapeuta: `
    SELECT l.paisDominio AS pais, l.active, t.seleccionable, t.home, COUNT(*) AS cuentas,
           SUM(t.id_login IS NULL) AS sin_perfil
      FROM login l LEFT JOIN terapeutas t ON t.id_login = l.id
     WHERE l.tipo = 2 AND l.paisDominio IN ('AR', 'UY')
     GROUP BY l.paisDominio, l.active, t.seleccionable, t.home ORDER BY cuentas DESC`,
  // Lo que deja el admin en el log de terapeutas: ¿hay una acción de aprobar/rechazar?
  acciones_log: `
    SELECT accion, COUNT(*) AS n, MIN(fecha) AS desde, MAX(fecha) AS hasta
      FROM terapeutas_log GROUP BY accion ORDER BY n DESC`,
};

type TablaRow = RowDataPacket & { TABLE_NAME: string; TABLE_ROWS: number | null };
type ColumnaRow = RowDataPacket & { TABLE_NAME: string; COLUMN_NAME: string; COLUMN_TYPE: string; COLUMN_KEY: string };

const IDENT = /^[A-Za-z0-9_]{1,64}$/;

export async function POST(request: Request) {
  let jwt = '';
  let tabla: string | null = null;
  let columna: string | null = null;
  let diagnostico: string | null = null;
  try {
    const body = await request.json();
    jwt = String(body?.jwt ?? '');
    tabla = body?.tabla ? String(body.tabla) : null;
    columna = body?.columna ? String(body.columna) : null;
    diagnostico = body?.diagnostico ? String(body.diagnostico) : null;
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
  }
  if (!jwt) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { data: u, error: authErr } = await sb.auth.getUser(jwt);
  if (authErr || !u?.user) return NextResponse.json({ error: 'Sesión inválida' }, { status: 401 });

  try {
    const db = process.env.MYSQL_DATABASE;
    if (diagnostico === 'registros') {
      const res = await withMysql(async (conn) => {
        const out: Record<string, unknown> = {};
        for (const [k, sql] of Object.entries(DIAGNOSTICO_REGISTROS)) {
          try {
            const [rows] = await conn.query<RowDataPacket[]>(sql);
            out[k] = rows;
          } catch (e) {
            out[k] = { error: e instanceof Error ? e.message : 'error' };
          }
        }
        return out;
      });
      return NextResponse.json(res);
    }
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
