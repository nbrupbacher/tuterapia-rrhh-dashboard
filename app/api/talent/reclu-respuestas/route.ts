import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { autenticarScript, errorJson } from '@/lib/google-script-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Respuestas de los postulantes (docs/reclutamiento-tablero.md, "Respuestas").
 *
 * El mismo Apps Script de la cola, cada 5 minutos:
 *   GET  ?pais=AR|UY → los hilos que tiene que mirar: los de los mails que ya
 *                      salieron a personas que siguen en proceso
 *   POST {pais, respuestas:[{proceso_id, thread_id, message_id, recibida_at,
 *        con_adjunto, rebote}]} → los mensajes de esos hilos que no mandó la casilla
 *
 * Se anota solo que respondió, cuándo y en qué hilo: el texto queda en Gmail.
 * Igual que la cola, cada casilla solo ve y reporta hilos de su país.
 */

const MAX_HILOS = 200;
// Después de Comenzó o No avanza se sigue mirando un tiempo: alguien puede
// contestar el mail de bienvenida o la devolución.
const DIAS_DESPUES_DE_CERRAR = 14;

type Pais = 'AR' | 'UY';
type Respuesta = {
  proceso_id: string;
  thread_id: string;
  message_id: string;
  recibida_at: string;
  con_adjunto?: boolean;
  rebote?: boolean;
};

function admin() {
  // Adentro del handler: CI compila sin la service key.
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
}

function paisDe(v: unknown): Pais | null {
  return v === 'AR' || v === 'UY' ? v : null;
}

function casillaDelPais(email: string, pais: Pais): boolean {
  return email.endsWith(pais === 'AR' ? '@tuterapia.com.ar' : '@tuterapia.com.uy');
}

export async function GET(request: Request) {
  const sb = admin();
  const quien = await autenticarScript(request, sb);
  if (quien instanceof NextResponse) return quien;

  const pais = paisDe(new URL(request.url).searchParams.get('pais'));
  if (!pais) return errorJson('Falta pais=AR o pais=UY', 400);
  if (!casillaDelPais(quien, pais)) return errorJson(`La casilla ${quien} no lee hilos de ${pais}`, 403);

  const corte = new Date(Date.now() - DIAS_DESPUES_DE_CERRAR * 86400000).toISOString();
  const { data: procs, error: e } = await sb
    .from('reclu_procesos')
    .select('id')
    .eq('pais', pais)
    .or(`etapa.not.in.(comenzo,no_avanza),etapa_desde.gte."${corte}"`);
  if (e) return errorJson(`Supabase: ${e.message}`, 500);
  if (!procs?.length) return NextResponse.json({ hilos: [] });

  const { data: env, error: e2 } = await sb
    .from('reclu_mails')
    .select('proceso_id,thread_id,enviado_at')
    .eq('pais', pais)
    .eq('estado', 'enviado')
    .in('proceso_id', procs.map((p) => p.id))
    .not('thread_id', 'is', null)
    .order('enviado_at', { ascending: false });
  if (e2) return errorJson(`Supabase: ${e2.message}`, 500);

  // Casi siempre es un solo hilo por persona (todo va en el mismo), pero si
  // alguno salió suelto también se mira.
  const vistos = new Set<string>();
  const hilos: { proceso_id: string; thread_id: string }[] = [];
  for (const r of env ?? []) {
    const k = `${r.proceso_id}|${r.thread_id}`;
    if (vistos.has(k)) continue;
    vistos.add(k);
    hilos.push({ proceso_id: r.proceso_id as string, thread_id: r.thread_id as string });
    if (hilos.length >= MAX_HILOS) break;
  }
  return NextResponse.json({ hilos });
}

export async function POST(request: Request) {
  const sb = admin();
  const quien = await autenticarScript(request, sb);
  if (quien instanceof NextResponse) return quien;

  let body: { pais?: unknown; respuestas?: unknown };
  try {
    body = await request.json();
  } catch {
    return errorJson('JSON inválido', 400);
  }
  const pais = paisDe(body.pais);
  if (!pais) return errorJson('Falta pais=AR o pais=UY', 400);
  if (!casillaDelPais(quien, pais)) return errorJson(`La casilla ${quien} no lee hilos de ${pais}`, 403);
  if (!Array.isArray(body.respuestas) || body.respuestas.length > 1000) return errorJson('respuestas inválido', 400);

  const validas = (body.respuestas as Respuesta[]).filter(
    (r) =>
      r &&
      typeof r.proceso_id === 'string' &&
      typeof r.thread_id === 'string' &&
      typeof r.message_id === 'string' &&
      !Number.isNaN(Date.parse(r.recibida_at)),
  );
  if (!validas.length) return NextResponse.json({ anotadas: 0 });

  // Solo hilos que salieron de esta casilla para ese proceso: el script no
  // puede anotar respuestas a nombre de cualquiera.
  const { data: propios, error: e } = await sb
    .from('reclu_mails')
    .select('proceso_id,thread_id')
    .eq('pais', pais)
    .in('thread_id', Array.from(new Set(validas.map((r) => r.thread_id))));
  if (e) return errorJson(`Supabase: ${e.message}`, 500);
  const ok = new Set((propios ?? []).map((p) => `${p.proceso_id}|${p.thread_id}`));

  const filas = validas
    .filter((r) => ok.has(`${r.proceso_id}|${r.thread_id}`))
    .map((r) => ({
      proceso_id: r.proceso_id,
      pais,
      thread_id: r.thread_id,
      message_id: r.message_id,
      recibida_at: new Date(r.recibida_at).toISOString(),
      con_adjunto: !!r.con_adjunto,
      rebote: !!r.rebote,
    }));
  if (!filas.length) return NextResponse.json({ anotadas: 0 });

  // El script manda todo lo que ve en cada vuelta: lo ya anotado se ignora
  // (message_id es único) y no vuelve a aparecer como sin ver.
  const { data, error: e2 } = await sb
    .from('reclu_respuestas')
    .upsert(filas, { onConflict: 'message_id', ignoreDuplicates: true })
    .select('id');
  if (e2) return errorJson(`Supabase: ${e2.message}`, 500);
  return NextResponse.json({ anotadas: data?.length ?? 0 });
}
