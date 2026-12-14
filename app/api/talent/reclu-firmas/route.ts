import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { autenticarScript, errorJson } from '@/lib/google-script-auth';
import { comparar, leerConstancia, mismoNombre, nombreDelAsunto, type Campo, type Control, type Leida, type Pais } from '@/lib/constancia';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Firma de T&C (docs/reclutamiento-tablero.md, "Firma de T&C").
 *
 *   POST {pais, message_id, asunto, recibido_at, pdf?: base64 de la constancia}
 *
 * El script de talent@ de cada país manda cada "Completado" de DocuSign que le
 * llega (va con copia en la plantilla). Acá se lee la constancia, se busca el
 * proceso y se compara con lo que la Matrix sabe de la persona.
 *
 * Se guarda solo cuándo firmó y si cada dato coincide o no (`tyc_control`):
 * los datos de la constancia no se guardan. No tilda "Firmó · datos OK": eso
 * lo hace Talent después de mirar lo que la Matrix no puede comparar.
 */

const MAX_PDF = 3 * 1024 * 1024;
// Puede llegar el aviso cuando ya la pasaron a Activar perfil.
const ETAPAS = ['ultimos', 'tyc', 'activar'];

type Pr = { id: string; nombre: string; email: string | null; etapa: string; postulacion_id: string | null; tyc_control: { msg?: string } | null };

function admin() {
  // Adentro del handler: CI compila sin la service key.
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
}

function casillaDelPais(email: string, pais: Pais): boolean {
  return email.endsWith(pais === 'AR' ? '@tuterapia.com.ar' : '@tuterapia.com.uy');
}
const norm = (s: string | null | undefined) => String(s ?? '').trim().toLowerCase();
const digitos = (s: string | null | undefined) => String(s ?? '').replace(/\D/g, '');

export async function POST(request: Request) {
  const sb = admin();
  const quien = await autenticarScript(request, sb);
  if (quien instanceof NextResponse) return quien;

  let body: { pais?: unknown; message_id?: unknown; asunto?: unknown; recibido_at?: unknown; pdf?: unknown };
  try {
    body = await request.json();
  } catch {
    return errorJson('JSON inválido', 400);
  }
  const pais = body.pais === 'AR' || body.pais === 'UY' ? (body.pais as Pais) : null;
  if (!pais) return errorJson('Falta pais=AR o pais=UY', 400);
  if (!casillaDelPais(quien, pais)) return errorJson(`La casilla ${quien} no lee firmas de ${pais}`, 403);
  const msg = typeof body.message_id === 'string' ? body.message_id.slice(0, 100) : '';
  const asunto = typeof body.asunto === 'string' ? body.asunto.slice(0, 300) : '';
  const recibido = typeof body.recibido_at === 'string' && !Number.isNaN(Date.parse(body.recibido_at)) ? new Date(body.recibido_at) : null;
  if (!msg || !recibido) return errorJson('Faltan message_id o recibido_at', 400);

  let pdf: Buffer | null = null;
  if (typeof body.pdf === 'string' && body.pdf) {
    pdf = Buffer.from(body.pdf, 'base64');
    if (pdf.length > MAX_PDF) return errorJson('La constancia es demasiado grande', 400);
  }
  const leida: Leida = pdf ? leerConstancia(pdf, pais) : { ok: false, error: 'El aviso no trae la constancia' };
  const datos: Partial<Record<Campo, string>> = leida.ok ? leida.datos : {};
  const delAsunto = nombreDelAsunto(asunto);

  const { data: procs, error: e } = await sb
    .from('reclu_procesos')
    .select('id,nombre,email,etapa,postulacion_id,tyc_control')
    .eq('pais', pais)
    .in('etapa', ETAPAS);
  if (e) return errorJson(`Supabase: ${e.message}`, 500);
  const lista = (procs ?? []) as Pr[];

  const postIds = lista.map((p) => p.postulacion_id).filter(Boolean) as string[];
  const posts = new Map<string, { email: string | null; cuit: string | null }>();
  if (postIds.length) {
    const { data: ps, error: e2 } = await sb.from('postulaciones').select('id,email,cuit').in('id', postIds);
    if (e2) return errorJson(`Supabase: ${e2.message}`, 500);
    for (const p of ps ?? []) posts.set(p.id as string, { email: p.email as string | null, cuit: p.cuit as string | null });
  }
  const mailsDe = (p: Pr) => [p.email, p.postulacion_id ? posts.get(p.postulacion_id)?.email : null].map(norm).filter(Boolean);

  // Quién firmó: primero por el mail que puso en la constancia; si no, por el
  // nombre del asunto o de la constancia; si no, por CUIT/RUT. Siempre uno solo:
  // con dos candidatos no se adivina.
  const unico = (f: (p: Pr) => boolean) => {
    const c = lista.filter(f);
    return c.length === 1 ? c[0] : null;
  };
  const correo = norm(datos.correo).replace(/\s/g, '');
  const doc = digitos(pais === 'AR' ? datos.cuit : datos.rut);
  const proc: Pr | null =
    (correo ? unico((p) => mailsDe(p).includes(correo)) : null) ??
    (delAsunto ? unico((p) => mismoNombre(p.nombre, delAsunto)) : null) ??
    (datos.nombre ? unico((p) => mismoNombre(p.nombre, datos.nombre)) : null) ??
    (doc.length >= 8 ? unico((p) => !!p.postulacion_id && digitos(posts.get(p.postulacion_id)?.cuit) === doc) : null);
  if (!proc) return NextResponse.json({ anotada: false, motivo: 'No encontré a quién corresponde (no está en Últimos pasos, T&C ni Activar)' });
  if (proc.tyc_control?.msg === msg) return NextResponse.json({ anotada: false, motivo: 'Ya estaba anotada', proceso_id: proc.id });

  let items: Control[] = [];
  if (leida.ok) {
    const post = proc.postulacion_id ? posts.get(proc.postulacion_id) : undefined;
    items = comparar(pais, datos, { nombre: proc.nombre, emails: mailsDe(proc), cuit: post?.cuit ?? null });
  }
  const control = {
    msg,
    leida: leida.ok,
    // Con strict apagado TS no achica la unión por `ok`: se pregunta por la clave.
    error: 'error' in leida ? leida.error : null,
    items,
    revisado_at: new Date().toISOString(),
  };
  const { error: e3 } = await sb
    .from('reclu_procesos')
    .update({ tyc_firma_detectada_at: recibido.toISOString(), tyc_control: control, actualizado_por: quien })
    .eq('id', proc.id);
  if (e3) return errorJson(`Supabase: ${e3.message}`, 500);
  return NextResponse.json({ anotada: true, proceso_id: proc.id, leida: leida.ok, distintos: items.filter((i) => i.estado === 'distinto').map((i) => i.campo) });
}
