import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { autenticarScript, errorJson } from '@/lib/google-script-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Respuestas de los formularios del proceso (docs/reclutamiento-tablero.md, "Lo automático").
 *   POST {form, respuestas:[{email, nombre, enviado_at}]}
 *
 * Cada formulario lo avisa el script de la cuenta que lo puede leer. Del
 * formulario solo llegan mail, nombre y hora, para encontrar a la persona; no
 * se guarda nada de eso (Info Plataforma tiene datos bancarios: no se leen).
 *
 * Solo tilda: no mueve de etapa. Las etapas aceptadas incluyen la anterior,
 * porque hay quien responde antes de que la pasen.
 */

const FORMS = {
  situacional: { cuenta: 'talent@tuterapia.com.ar', col: 'situacional_at', etapas: ['entrevista', 'situacional'], firma: 'Formulario situacional' },
  info_plataforma: { cuenta: 'talent@tuterapia.com.uy', col: 'info_plataforma_at', etapas: ['situacional', 'ultimos', 'tyc'], firma: 'Formulario Info Plataforma' },
  especializaciones: { cuenta: 'talent@tuterapia.com.uy', col: 'especializaciones_at', etapas: ['situacional', 'ultimos', 'tyc'], firma: 'Formulario Especializaciones' },
} as const;
type FormK = keyof typeof FORMS;

type Resp = { email?: string; nombre?: string; enviado_at?: string; fila?: number };

// Situacional: link a la fila de la persona en la planilla de respuestas. El
// link a la respuesta en el formulario (#response=) no sirve: Forms lo ignora
// y abre siempre la respuesta 1. La fila la calcula el script por el orden de
// las respuestas; vale mientras nadie ordene la planilla.
const PLANILLA_SITUACIONAL = '1lS82S1-HFw-kOxsA6vmufypaGa7Y2izeGNC3_NLhnvY';
const HOJA_SITUACIONAL = 1960736408;
function urlSituacional(fila: number | undefined): string | null {
  return Number.isInteger(fila) && fila! >= 2 && fila! <= 100000
    ? `https://docs.google.com/spreadsheets/d/${PLANILLA_SITUACIONAL}/edit#gid=${HOJA_SITUACIONAL}&range=${fila}:${fila}`
    : null;
}
type Proc = { id: string; etapa: string; email: string | null; nombre: string; hecho: string | null; situacional_url?: string | null };

function admin() {
  // Adentro del handler: CI compila sin la service key.
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
}

function norm(s: string | null | undefined): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Por mail; si no coincide, por nombre completo y solo si hay una sola persona así. */
function buscar(procs: Proc[], r: Resp, etapaPropia: string): Proc | null {
  const mail = norm(r.email);
  if (mail) {
    const p = procs.filter((x) => norm(x.email) === mail);
    if (p.length) return p.find((x) => x.etapa === etapaPropia) ?? p[0];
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

  let body: { form?: unknown; respuestas?: unknown };
  try {
    body = await request.json();
  } catch {
    return errorJson('JSON inválido', 400);
  }
  // Sin `form`: el script de agenda de talent@.ar, que solo manda el situacional.
  const k = (body.form ?? 'situacional') as FormK;
  const F = FORMS[k];
  if (!F) return errorJson('form inválido', 400);
  if (quien.toLowerCase() !== F.cuenta) return errorJson(`El formulario ${k} lo avisa ${F.cuenta}, no ${quien}`, 403);
  const etapaPropia = k === 'situacional' ? 'situacional' : 'ultimos';

  if (!Array.isArray(body.respuestas) || body.respuestas.length > 500) return errorJson('respuestas inválido', 400);
  const respuestas = body.respuestas as Resp[];
  if (!respuestas.length) return NextResponse.json({ marcadas: 0, sin_persona: 0 });

  const { data: procs, error } = await sb.from('reclu_procesos').select(`id,etapa,email,nombre,hecho:${F.col}${k === 'situacional' ? ',situacional_url' : ''}`).in('etapa', F.etapas as unknown as string[]);
  if (error) return errorJson(`Supabase: ${error.message}`, 500);

  let marcadas = 0;
  let sin_persona = 0;
  for (const r of respuestas) {
    const p = buscar((procs ?? []) as unknown as Proc[], r, etapaPropia);
    if (!p) {
      sin_persona++;
      continue;
    }
    const url = k === 'situacional' ? urlSituacional(r.fila) : null;
    if (p.hecho) {
      // Ya estaba tildado (a mano o antes del link): se completa o corrige solo el link.
      if (url && p.situacional_url !== url) {
        const { error: e1 } = await sb.from('reclu_procesos').update({ situacional_url: url }).eq('id', p.id);
        if (e1) return errorJson(`Supabase: ${e1.message}`, 500);
        p.situacional_url = url;
      }
      continue; // la primera respuesta manda
    }
    const cuando = r.enviado_at && !Number.isNaN(Date.parse(r.enviado_at)) ? new Date(r.enviado_at).toISOString() : new Date().toISOString();
    const { error: e2 } = await sb
      .from('reclu_procesos')
      .update({ [F.col]: cuando, actualizado_por: F.firma, ...(url ? { situacional_url: url } : {}) })
      .eq('id', p.id)
      .is(F.col, null);
    if (e2) return errorJson(`Supabase: ${e2.message}`, 500);
    p.hecho = cuando;
    marcadas++;
  }
  return NextResponse.json({ marcadas, sin_persona });
}
