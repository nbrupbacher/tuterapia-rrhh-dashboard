import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { autenticarScript, errorJson } from '@/lib/google-script-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Cola de mails de Reclutamiento (docs/reclutamiento-tablero.md, "Mails").
 *
 * Los botones de la Matrix agregan filas a `reclu_mails`. El Apps Script de
 * cada casilla talent@ (apps-script/mails-reclutamiento) pasa cada minuto:
 *   GET  ?pais=AR|UY  → los pendientes de su país, con el hilo donde responder
 *   POST {pais, resultados:[{id, ok, thread_id?, error?}]} → qué salió
 *
 * Cada casilla solo ve su país: un mail de Uruguay nunca sale desde la
 * casilla de Argentina, aunque alguien pegue el script con el PAIS mal puesto
 * en una cuenta .com.ar (el dominio de quien llama tiene que coincidir).
 */

const MAX = 20;
const MAX_INTENTOS = 3;

type Pais = 'AR' | 'UY';
type Resultado = { id: string; ok: boolean; thread_id?: string | null; error?: string | null };

function admin() {
  // Adentro del handler: CI compila sin la service key.
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
}

function paisDe(v: unknown): Pais | null {
  return v === 'AR' || v === 'UY' ? v : null;
}

/** La casilla .com.ar manda Argentina y la .com.uy Uruguay; nada cruzado. */
function casillaDelPais(email: string, pais: Pais): boolean {
  return email.endsWith(pais === 'AR' ? '@tuterapia.com.ar' : '@tuterapia.com.uy');
}

export async function GET(request: Request) {
  const sb = admin();
  const quien = await autenticarScript(request, sb);
  if (quien instanceof NextResponse) return quien;

  const pais = paisDe(new URL(request.url).searchParams.get('pais'));
  if (!pais) return errorJson('Falta pais=AR o pais=UY', 400);
  if (!casillaDelPais(quien, pais)) return errorJson(`La casilla ${quien} no manda mails de ${pais}`, 403);

  const { data: pend, error: e } = await sb
    .from('reclu_mails')
    .select('id,proceso_id,tipo,para,nombre,recruiter,modo_prueba')
    .eq('pais', pais)
    .eq('estado', 'pendiente')
    // Los que tienen hora de salida (la devolución, 3 h después) esperan acá:
    // el script no se entera de que existen hasta que llega la hora.
    .or(`salir_desde.is.null,salir_desde.lte."${new Date().toISOString()}"`)
    .order('created_at', { ascending: true })
    .limit(MAX);
  if (e) return errorJson(`Supabase: ${e.message}`, 500);
  if (!pend?.length) return NextResponse.json({ mails: [] });

  // El hilo del último mail que ya le salió a cada persona: así la respuesta
  // cae en la misma conversación ("Re: Propuesta Tu Terapia").
  const procesos = Array.from(new Set(pend.map((m) => m.proceso_id).filter(Boolean)));
  const hilos = new Map<string, string>();
  if (procesos.length) {
    const { data: env, error: e2 } = await sb
      .from('reclu_mails')
      .select('proceso_id,thread_id,enviado_at')
      .in('proceso_id', procesos)
      .eq('estado', 'enviado')
      .not('thread_id', 'is', null)
      .order('enviado_at', { ascending: true });
    if (e2) return errorJson(`Supabase: ${e2.message}`, 500);
    // Ordenado de más viejo a más nuevo: el último que se escribe gana.
    for (const r of env ?? []) hilos.set(r.proceso_id as string, r.thread_id as string);
  }

  return NextResponse.json({
    mails: pend.map((m) => ({
      id: m.id,
      tipo: m.tipo,
      para: m.para,
      nombre: m.nombre,
      recruiter: m.recruiter,
      modo_prueba: m.modo_prueba,
      thread_id: (m.proceso_id && hilos.get(m.proceso_id)) || null,
    })),
  });
}

export async function POST(request: Request) {
  const sb = admin();
  const quien = await autenticarScript(request, sb);
  if (quien instanceof NextResponse) return quien;

  let body: { pais?: unknown; resultados?: unknown };
  try {
    body = await request.json();
  } catch {
    return errorJson('JSON inválido', 400);
  }
  const pais = paisDe(body.pais);
  if (!pais) return errorJson('Falta pais=AR o pais=UY', 400);
  if (!casillaDelPais(quien, pais)) return errorJson(`La casilla ${quien} no manda mails de ${pais}`, 403);
  if (!Array.isArray(body.resultados) || body.resultados.length > MAX * 2) return errorJson('resultados inválido', 400);

  let actualizados = 0;
  const errores: string[] = [];
  for (const r of body.resultados as Resultado[]) {
    if (!r || typeof r.id !== 'string') continue;
    // Solo se tocan filas pendientes de este país: un id ajeno o repetido no
    // pisa un mail ya enviado.
    const { data: fila, error: e } = await sb
      .from('reclu_mails')
      .select('intentos')
      .eq('id', r.id)
      .eq('pais', pais)
      .eq('estado', 'pendiente')
      .maybeSingle();
    if (e) { errores.push(`${r.id}: ${e.message}`); continue; }
    if (!fila) continue;

    const intentos = (fila.intentos ?? 0) + 1;
    const cambios = r.ok
      ? { estado: 'enviado', thread_id: r.thread_id ?? null, enviado_at: new Date().toISOString(), error: null, intentos }
      : {
          // Un error pasajero (Gmail lento) se reintenta en la próxima vuelta;
          // a los 3 queda en error para que alguien lo mire en la ficha.
          estado: intentos >= MAX_INTENTOS ? 'error' : 'pendiente',
          error: String(r.error ?? 'Error sin detalle').slice(0, 500),
          intentos,
        };
    const { error: e2 } = await sb.from('reclu_mails').update(cambios).eq('id', r.id).eq('estado', 'pendiente');
    if (e2) errores.push(`${r.id}: ${e2.message}`);
    else actualizados++;
  }
  return NextResponse.json({ actualizados, errores });
}
