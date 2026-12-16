import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { guardarPerfiles, perfilFila, type PerfilFila } from '@/lib/perfiles-plataforma';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Carga el export "terapeutas" de la plataforma (todos los perfiles que hubo,
 * activos e inactivos) en `perfiles_plataforma`. Reclutamiento lo usa para
 * reconocer a quien estuvo antes de abril 2026 y se vuelve a postular. Los
 * activos se actualizan solos todos los días con el sync del vivo
 * (lib/perfiles-plataforma.ts); este export hace falta para los inactivos.
 *
 * Como la carga del CSV del mes: la hace alguien logueado en la Matrix (va el
 * JWT de la sesión) y se escribe con la service key. Se manda solo número de
 * perfil, país, nombre y mail: el export trae teléfono, fecha de nacimiento y
 * género, y eso no se guarda (supabase/aplicadas/2026-11-28_perfiles_plataforma.sql).
 * Mandar el mismo perfil otra vez lo actualiza, no lo duplica.
 */

const MAX_FILAS = 5000;

type Fila = { pais: string; id: string; email: string; nombre: string };

export async function POST(request: Request) {
  let jwt: string;
  let filas: Fila[];
  try {
    const body = await request.json();
    jwt = String(body?.jwt ?? '');
    filas = Array.isArray(body?.filas) ? (body.filas as Fila[]).slice(0, MAX_FILAS) : [];
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
  }
  if (!jwt) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const sbUser = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const { data: userData, error: authErr } = await sbUser.auth.getUser(jwt);
  if (authErr || !userData?.user) return NextResponse.json({ error: 'Sesión inválida' }, { status: 401 });

  const porId = new Map<string, PerfilFila>();
  let descartadas = 0;
  for (const f of filas) {
    const p = perfilFila(f?.id, f?.pais, f?.nombre, f?.email);
    if (!p) {
      descartadas++;
      continue;
    }
    porId.set(p.id, p);
  }
  const rows = Array.from(porId.values());
  if (!rows.length) return NextResponse.json({ error: 'No hay perfiles válidos', descartadas }, { status: 400 });

  const sb = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  try {
    await guardarPerfiles(sb, rows);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'error' }, { status: 500 });
  }
  console.log('[talent/perfiles-plataforma]', userData.user.email, rows.length, 'descartadas', descartadas);
  return NextResponse.json({ guardados: rows.length, descartadas });
}
