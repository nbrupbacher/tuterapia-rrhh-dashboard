import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Carga el export "terapeutas" de la plataforma (todos los perfiles que hubo,
 * activos e inactivos) en `perfiles_plataforma`. Reclutamiento lo usa para
 * reconocer a quien estuvo antes de abril 2026 y se vuelve a postular.
 *
 * Como la carga del CSV del mes: la hace alguien logueado en la Matrix (va el
 * JWT de la sesión) y se escribe con la service key. Se manda solo número de
 * perfil, país, nombre y mail: el export trae teléfono, fecha de nacimiento y
 * género, y eso no se guarda (supabase/aplicadas/2026-11-28_perfiles_plataforma.sql).
 * Mandar el mismo perfil otra vez lo actualiza, no lo duplica.
 */

const MAX_FILAS = 5000;

type Fila = { pais: string; id: string; email: string; nombre: string };

// El export trae algunos nombres con entidades HTML ("Anah&iacute;").
function sinEntidades(s: string): string {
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

  const porId = new Map<string, Record<string, unknown>>();
  let descartadas = 0;
  for (const f of filas) {
    const id = String(f?.id ?? '').trim();
    const pais = f?.pais === 'AR' || f?.pais === 'UY' ? f.pais : null;
    const nombre = sinEntidades(String(f?.nombre ?? '').trim()).slice(0, 200);
    const email = String(f?.email ?? '').trim().toLowerCase().slice(0, 200);
    if (!/^\d+$/.test(id) || !pais || !nombre) {
      descartadas++;
      continue;
    }
    porId.set(id, { id, pais, nombre, email: email.includes('@') ? email : null });
  }
  const rows = Array.from(porId.values());
  if (!rows.length) return NextResponse.json({ error: 'No hay perfiles válidos', descartadas }, { status: 400 });

  const sb = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  for (let i = 0; i < rows.length; i += 1000) {
    const { error: e } = await sb.from('perfiles_plataforma').upsert(rows.slice(i, i + 1000), { onConflict: 'id' });
    if (e) return NextResponse.json({ error: e.message }, { status: 500 });
  }
  console.log('[talent/perfiles-plataforma]', userData.user.email, rows.length, 'descartadas', descartadas);
  return NextResponse.json({ guardados: rows.length, descartadas });
}
