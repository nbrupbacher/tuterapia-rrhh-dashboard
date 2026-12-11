import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { autenticarScript, errorJson } from '@/lib/google-script-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Respuestas del formulario situacional (docs/reclutamiento-tablero.md, "Lo automático").
 *
 * El formulario es de talent@tuterapia.com.ar y su respuesta la avisa el
 * script de esa cuenta (apps-script/agenda-reclutamiento), en el momento:
 *   POST {respuestas:[{email, nombre, enviado_at}]}
 *
 * Solo tilda `situacional_at`: no mueve de etapa. Si la persona todavía está
 * en Entrevista, la tarjeta muestra que ya respondió.
 */

const CUENTA_DEL_FORM = 'talent@tuterapia.com.ar';
const ETAPAS = ['entrevista', 'situacional'];

type Resp = { email?: string; nombre?: string; enviado_at?: string };
type Proc = { id: string; etapa: string; email: string | null; nombre: string; situacional_at: string | null };

function admin() {
  // Adentro del handler: CI compila sin la service key.
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
}

function norm(s: string | null | undefined): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Por mail; si no coincide, por nombre completo y solo si hay una sola persona así. */
function buscar(procs: Proc[], r: Resp): Proc | null {
  const mail = norm(r.email);
  if (mail) {
    const p = procs.filter((x) => norm(x.email) === mail);
    if (p.length) return p.find((x) => x.etapa === 'situacional') ?? p[0];
  }
  const n = norm(r.nombre);
  if (!n) return null;
  const porNombre = procs.filter((x) => norm(x.nombre) === n);
  return porNombre.length === 1 ? porNombre[0] : null;
}

export async function POST(request: Request) {
  const sb = admin();
  const quien = await autenticarScript(request, sb);
  if (quien instanceof NextResponse) return quien;
  if (quien.toLowerCase() !== CUENTA_DEL_FORM) return errorJson(`El situacional lo avisa ${CUENTA_DEL_FORM}, no ${quien}`, 403);

  let body: { respuestas?: unknown };
  try {
    body = await request.json();
  } catch {
    return errorJson('JSON inválido', 400);
  }
  if (!Array.isArray(body.respuestas) || body.respuestas.length > 500) return errorJson('respuestas inválido', 400);
  const respuestas = body.respuestas as Resp[];
  if (!respuestas.length) return NextResponse.json({ marcadas: 0, sin_persona: 0 });

  const { data: procs, error } = await sb.from('reclu_procesos').select('id,etapa,email,nombre,situacional_at').in('etapa', ETAPAS);
  if (error) return errorJson(`Supabase: ${error.message}`, 500);

  let marcadas = 0;
  let sin_persona = 0;
  for (const r of respuestas) {
    const p = buscar((procs ?? []) as Proc[], r);
    if (!p) {
      sin_persona++;
      continue;
    }
    if (p.situacional_at) continue; // ya estaba: la primera respuesta manda
    const cuando = r.enviado_at && !Number.isNaN(Date.parse(r.enviado_at)) ? new Date(r.enviado_at).toISOString() : new Date().toISOString();
    const { error: e2 } = await sb
      .from('reclu_procesos')
      .update({ situacional_at: cuando, actualizado_por: 'Formulario situacional' })
      .eq('id', p.id)
      .is('situacional_at', null);
    if (e2) return errorJson(`Supabase: ${e2.message}`, 500);
    p.situacional_at = cuando;
    marcadas++;
  }
  return NextResponse.json({ marcadas, sin_persona });
}
