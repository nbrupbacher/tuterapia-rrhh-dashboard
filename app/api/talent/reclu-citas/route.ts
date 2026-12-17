import { NextResponse } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { autenticarScript, errorJson } from '@/lib/google-script-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Citas de entrevista desde las agendas (docs/reclutamiento-tablero.md, "Agenda").
 *
 * El Apps Script de cada agenda (apps-script/agenda-reclutamiento) manda cada
 * 5 minutos los eventos que cambiaron:
 *   POST {eventos:[{id, cancelado?, inicio?, invitados?:[{email, nombre}]}]}
 *
 * Las agendas no son por país (la de Orne recibe gente de Uruguay y de
 * Argentina): lo que importa es de quién es la cuenta. Solo estas dos cuentas
 * pueden avisar citas.
 */

const AGENDAS: Record<string, string> = {
  'talent@tuterapia.com.ar': 'Orne',
  'people@tuterapia.com.uy': 'Belu',
};

// Etapas donde una reserva tiene sentido. Antes de Entrevista, reservar la
// mueve; en Entrevista solo actualiza la fecha.
const MUEVE = ['propuesta', 'agenda'];
const ACTUALIZA = ['entrevista'];

type Evento = {
  id: string;
  cancelado?: boolean;
  inicio?: string;
  invitados?: { email?: string; nombre?: string }[];
  // Link de la grabación, cuando Meet ya la adjuntó al evento.
  grabacion?: string;
};
type Proc = { id: string; etapa: string; email: string | null; nombre: string; entrevista_at: string | null };
type Cita = { id: string; proceso_id: string; inicio: string; estado: string; historial: unknown[] };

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

/**
 * Por mail primero. Si reservó con otro mail, por nombre completo, y solo si
 * hay una sola persona con ese nombre esperando entrevista: mejor no mover a
 * nadie que mover a la persona equivocada.
 */
function buscar(procs: Proc[], ev: Evento): Proc | null {
  const mails = new Set((ev.invitados ?? []).map((i) => norm(i.email)).filter(Boolean));
  const porMail = procs.filter((p) => p.email && mails.has(norm(p.email)));
  if (porMail.length === 1) return porMail[0];
  if (porMail.length > 1) return porMail.find((p) => MUEVE.includes(p.etapa)) ?? porMail[0];
  const nombres = new Set((ev.invitados ?? []).map((i) => norm(i.nombre)).filter(Boolean));
  const porNombre = procs.filter((p) => nombres.has(norm(p.nombre)));
  return porNombre.length === 1 ? porNombre[0] : null;
}

/**
 * Guarda el link de la grabación en el proceso. Solo si no tenía uno: si la
 * recruiter pegó otro a mano, ese manda. Vale en cualquier etapa (la grabación
 * llega después de la entrevista, y para entonces puede estar en Situacional).
 */
async function guardarGrabacion(sb: SupabaseClient, procesoId: string, url: string | undefined): Promise<boolean> {
  if (!url || !/^https:\/\/(drive|docs)\.google\.com\//.test(url)) return false;
  const { data, error } = await sb.from('reclu_procesos').update({ grabacion_url: url }).eq('id', procesoId).is('grabacion_url', null).select('id');
  if (error) throw new Error(error.message);
  return !!data?.length;
}

async function moverAEntrevista(sb: SupabaseClient, p: Proc, inicio: string, recruiter: string) {
  const { data, error } = await sb
    .from('reclu_procesos')
    .update({ etapa: 'entrevista', etapa_desde: new Date().toISOString(), entrevista_at: inicio, actualizado_por: `Agenda de ${recruiter}` })
    .eq('id', p.id)
    .eq('etapa', p.etapa)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) return; // alguien la movió a mano recién: no se pisa
  await sb.from('reclu_movimientos').insert({
    proceso_id: p.id,
    de_etapa: p.etapa,
    a_etapa: 'entrevista',
    motivo: `Reservó en la agenda de ${recruiter}`,
    hecho_por: `Agenda de ${recruiter}`,
  });
  // Moverla es haberla atendido, igual que desde la Matrix.
  await sb.from('reclu_respuestas').update({ vista_at: new Date().toISOString(), vista_por: `Agenda de ${recruiter}` }).eq('proceso_id', p.id).is('vista_at', null);
}

export async function POST(request: Request) {
  const sb = admin();
  const quien = await autenticarScript(request, sb);
  if (quien instanceof NextResponse) return quien;
  const cuenta = quien.toLowerCase();
  const recruiter = AGENDAS[cuenta];
  if (!recruiter) return errorJson(`La cuenta ${quien} no es una agenda de entrevistas`, 403);

  let body: { eventos?: unknown };
  try {
    body = await request.json();
  } catch {
    return errorJson('JSON inválido', 400);
  }
  if (!Array.isArray(body.eventos) || body.eventos.length > 500) return errorJson('eventos inválido', 400);
  const eventos = (body.eventos as Evento[]).filter((e) => e && typeof e.id === 'string');
  if (!eventos.length) return NextResponse.json({ nuevas: 0, cambiadas: 0, canceladas: 0, sin_persona: 0, grabaciones: 0 });

  const { data: conocidas, error: e1 } = await sb
    .from('reclu_citas')
    .select('id,event_id,proceso_id,inicio,estado,historial')
    .eq('cuenta', cuenta)
    .in('event_id', eventos.map((e) => e.id));
  if (e1) return errorJson(`Supabase: ${e1.message}`, 500);
  const porEvento = new Map((conocidas ?? []).map((c) => [c.event_id as string, c as Cita]));

  const { data: procs, error: e2 } = await sb
    .from('reclu_procesos')
    .select('id,etapa,email,nombre,entrevista_at')
    .in('etapa', [...MUEVE, ...ACTUALIZA]);
  if (e2) return errorJson(`Supabase: ${e2.message}`, 500);
  const procPorId = new Map((procs ?? []).map((p) => [p.id as string, p as Proc]));

  const ahora = new Date().toISOString();
  const cuenta_ = { nuevas: 0, cambiadas: 0, canceladas: 0, sin_persona: 0, grabaciones: 0 };
  const errores: string[] = [];

  for (const ev of eventos) {
    try {
      const ya = porEvento.get(ev.id);
      if (ev.cancelado) {
        // Una cancelación de un evento que no anotamos (no era una entrevista
        // de alguien en proceso) no interesa.
        if (!ya || ya.estado === 'cancelada') continue;
        await sb.from('reclu_citas').update({ estado: 'cancelada', cancelada_at: ahora, vista_at: null, vista_por: null, updated_at: ahora }).eq('id', ya.id);
        cuenta_.canceladas++;
        continue;
      }
      if (!ev.inicio || Number.isNaN(Date.parse(ev.inicio))) continue;
      const inicio = new Date(ev.inicio).toISOString();

      if (ya) {
        // La grabación llega como un cambio más del evento (misma hora): se
        // mira antes de descartarlo por "nada cambió".
        if (await guardarGrabacion(sb, ya.proceso_id, ev.grabacion)) cuenta_.grabaciones++;
        if (new Date(ya.inicio).getTime() === new Date(inicio).getTime() && ya.estado === 'reservada') continue;
        // Misma cita con otra hora: una reprogramación, sin aviso.
        const historial = [...(ya.historial ?? []), { inicio: ya.inicio, cambio_at: ahora }];
        await sb.from('reclu_citas').update({ inicio, estado: 'reservada', cancelada_at: null, historial, updated_at: ahora }).eq('id', ya.id);
        const p = procPorId.get(ya.proceso_id);
        if (p && ACTUALIZA.includes(p.etapa)) await sb.from('reclu_procesos').update({ entrevista_at: inicio }).eq('id', p.id);
        cuenta_.cambiadas++;
        continue;
      }

      // El mismo evento ya anotado desde la otra agenda: es que una recruiter
      // invitó a la otra a su entrevista, no una reserva nueva (pasó el 16/12:
      // sumaba un ↻ que no existía). Se anota la cita de esta agenda para el
      // aviso "también está en la entrevista" (el front cuenta una sola por
      // evento), pero no se mueve ni se toca el proceso.
      const { data: otra, error: eo } = await sb.from('reclu_citas').select('proceso_id').eq('event_id', ev.id).neq('cuenta', cuenta).limit(1);
      if (eo) throw new Error(eo.message);
      if (otra?.length) {
        if (await guardarGrabacion(sb, otra[0].proceso_id, ev.grabacion)) cuenta_.grabaciones++;
        const { error: ed } = await sb
          .from('reclu_citas')
          .upsert({ proceso_id: otra[0].proceso_id, cuenta, recruiter, event_id: ev.id, inicio }, { onConflict: 'cuenta,event_id', ignoreDuplicates: true });
        if (ed) throw new Error(ed.message);
        continue;
      }

      const p = buscar(procs as Proc[], ev);
      if (!p) {
        cuenta_.sin_persona++;
        continue;
      }
      const { error: ei } = await sb
        .from('reclu_citas')
        .upsert({ proceso_id: p.id, cuenta, recruiter, event_id: ev.id, inicio }, { onConflict: 'cuenta,event_id', ignoreDuplicates: true });
      if (ei) throw new Error(ei.message);
      // Si había cancelado y volvió a reservar, el aviso de cancelación se apaga solo.
      await sb.from('reclu_citas').update({ vista_at: ahora, vista_por: `Agenda de ${recruiter}` }).eq('proceso_id', p.id).eq('estado', 'cancelada').is('vista_at', null);
      if (MUEVE.includes(p.etapa)) await moverAEntrevista(sb, p, inicio, recruiter);
      else if (ACTUALIZA.includes(p.etapa)) await sb.from('reclu_procesos').update({ entrevista_at: inicio }).eq('id', p.id);
      if (await guardarGrabacion(sb, p.id, ev.grabacion)) cuenta_.grabaciones++;
      cuenta_.nuevas++;
    } catch (e) {
      errores.push(`${ev.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return NextResponse.json({ ...cuenta_, errores });
}
