/**
 * Solapa Reclutamiento, tablero por etapas: tipos, reglas y escrituras.
 *
 * Las reglas salen de docs/reclutamiento-tablero.md (si una cambia, se cambia
 * primero ahí). El cruce con quienes ya estuvieron y los mínimos siguen en
 * lib/reclutamiento.ts: acá no se reinventan.
 *
 * Todo lo que escribe está en este archivo, para que se vea en un solo lugar
 * qué toca la base cada botón:
 *   - reclu_procesos: una fila por persona en proceso.
 *   - reclu_movimientos: una línea por cada cambio de etapa. Nunca se borra:
 *     de ahí salen los tiempos de Métricas.
 *   - reclu_mails: la cola. La Matrix no manda mails; anota el pendiente y el
 *     Apps Script de la casilla del país lo manda. `modo_prueba` NO se toca
 *     desde acá: el default de la tabla (true) es la seguridad, y se apaga
 *     solo cuando Caro lo dice.
 */

import { getSupabase } from '@/lib/supabase';
import type { Cruce, Postulacion } from '@/lib/reclutamiento';

export type EtapaK =
  | 'propuesta'
  | 'agenda'
  | 'entrevista'
  | 'situacional'
  | 'ultimos'
  | 'tyc'
  | 'activar'
  | 'comenzo'
  | 'no_avanza';

export type TipoMail =
  | 'propuesta'
  | 'agenda_uy'
  | 'proximo'
  | 'ultimos'
  | 'tyc'
  | 'comienza'
  | 'devolucion'
  | 'cierre_ausente'
  | 'cierre_sin_respuesta'
  | 'cierre_desiste'
  | 'devolucion_junior';

export type Proc = {
  id: string;
  postulacion_id: string | null;
  planilla_clave: string | null;
  pais: 'AR' | 'UY';
  nombre: string;
  email: string | null;
  telefono: string | null;
  recruiter: string;
  etapa: EtapaK;
  etapa_desde: string | null;
  destacado: boolean;
  motivo_no_avanza: string | null;
  salio_en: string | null;
  entrevista_at: string | null;
  grabacion_url: string | null;
  situacional_at: string | null;
  // La respuesta de esa persona en el formulario (vista Individual): la pone el script.
  situacional_url?: string | null;
  info_plataforma_at: string | null;
  especializaciones_at: string | null;
  // Fila de la respuesta en la planilla de cada formulario: la pone el script de talent@.uy.
  info_plataforma_url?: string | null;
  especializaciones_url?: string | null;
  tyc_enviado_at: string | null;
  // El sobre de DocuSign (lo manda Talent a mano); tyc_enviado_at es el mail que avisa.
  contrato_enviado_at?: string | null;
  tyc_firmado_at: string | null;
  // Lo pone el script de talent@ con el "Completado" de DocuSign: cuándo firmó y
  // si los datos de la constancia coinciden con los de la Matrix (sin los datos).
  tyc_firma_detectada_at?: string | null;
  tyc_control?: TycControl | null;
  dgi_recibido_at: string | null;
  dgi_link: string | null;
  dgi_excepcion: boolean;
  perfil_activado_at: string | null;
  links_enviados_at: string | null;
  wpp_caro_at: string | null;
  wpp_orne_at: string | null;
  importado: boolean;
  actualizado_por: string | null;
  created_at: string;
  updated_at: string;
};

export type Mov = {
  id: string;
  proceso_id: string;
  de_etapa: string | null;
  a_etapa: string;
  motivo: string | null;
  hecho_por: string;
  created_at: string;
};

// 1 cumple / 0 no cumple; 0 Bien / 1 A revisar / 2 Mal; null = sin marcar.
export type Entrev = {
  proceso_id: string;
  requisitos: (number | null)[];
  preguntas: (number | null)[];
  observaciones: string[];
  decision_final: 'avanza' | 'en_duda' | 'no_avanza' | null;
  actualizado_por: string | null;
  updated_at: string;
};

export type MailRow = {
  id: string;
  proceso_id: string | null;
  pais: 'AR' | 'UY';
  tipo: TipoMail;
  para: string;
  recruiter: string | null;
  estado: 'pendiente' | 'enviado' | 'error' | 'cancelado';
  error: string | null;
  intentos: number;
  pedido_por: string;
  created_at: string;
  enviado_at: string | null;
  salir_desde?: string | null;
};

// Una respuesta de la persona a un mail de la cola. Solo el aviso: el texto
// se lee en Gmail (docs/reclutamiento-tablero.md, "Respuestas").
export type RespRow = {
  id: string;
  proceso_id: string;
  pais: 'AR' | 'UY';
  thread_id: string;
  recibida_at: string;
  con_adjunto: boolean;
  rebote: boolean;
  vista_at: string | null;
  vista_por: string | null;
};

// Una entrevista reservada en la agenda de Orne o Belu
// (docs/reclutamiento-tablero.md, "Agenda").
export type CitaRow = {
  id: string;
  proceso_id: string;
  // El mismo evento de Calendar: si una recruiter invita a la otra, aparece en
  // las dos agendas con el mismo id (pasó con Rocío Toledo, 16/12).
  event_id?: string;
  recruiter: string;
  inicio: string;
  estado: 'reservada' | 'cancelada';
  // `por`: la recruiter, si el cambio lo hizo ella y no el postulante (lo
  // marca a mano: Calendar no dice quién movió el evento).
  historial: { inicio: string; cambio_at: string; por?: string | null }[];
  cancelada_at: string | null;
  cancelada_por?: string | null;
  vista_at: string | null;
  created_at: string;
  updated_at: string;
};

/** Cuántas veces cambió la entrevista: citas nuevas después de la primera más cada cambio de hora. */
/**
 * Una cita por evento: si Orne invita a Belu a su entrevista (o al revés), el
 * script de la otra agenda la anotaba como una reserva nueva y sumaba un ↻
 * que no existía. Queda la primera, la de la agenda donde se reservó.
 */
export function citasUnicas(citas: CitaRow[]): CitaRow[] {
  const vistos = new Set<string>();
  return citas
    .slice()
    .sort((a, b) => (a.created_at < b.created_at ? -1 : 1))
    .filter((c) => {
      if (!c.event_id) return true;
      if (vistos.has(c.event_id)) return false;
      vistos.add(c.event_id);
      return true;
    });
}

export function reprogramaciones(citas: CitaRow[]): number {
  if (!citas.length) return 0;
  // Solo los cambios del postulante: los que hizo la recruiter no le juegan en contra.
  const orden = citasUnicas(citas);
  let n = 0;
  orden.forEach((c, i) => {
    const prev = orden[i - 1];
    // Volver a reservar después de cancelar cuenta como cambio, salvo que la cancelación fuera de la recruiter.
    if (prev && !(prev.estado === 'cancelada' && prev.cancelada_por)) n++;
    n += (c.historial ?? []).filter((h) => !h.por).length;
  });
  return n;
}

/** "Fue la reclu" en un cambio de hora (o deshacerlo con null). */
export async function marcarCambioReclu(c: CitaRow, i: number, por: string | null): Promise<CitaRow> {
  const historial = (c.historial ?? []).map((h, j) => (j === i ? { ...h, por } : h));
  const { error } = await getSupabase().from('reclu_citas').update({ historial }).eq('id', c.id);
  if (error) throw new Error(`No se pudo guardar: ${error.message}`);
  return { ...c, historial };
}

/** "Fue la reclu" en una cancelación: también apaga el aviso, ya lo sabe. */
export async function marcarCancelacionReclu(c: CitaRow, por: string | null, userEmail: string): Promise<CitaRow> {
  const ahora = new Date().toISOString();
  const cambios = por ? { cancelada_por: por, vista_at: c.vista_at ?? ahora, vista_por: userEmail } : { cancelada_por: null };
  const { error } = await getSupabase().from('reclu_citas').update(cambios).eq('id', c.id);
  if (error) throw new Error(`No se pudo guardar: ${error.message}`);
  return { ...c, cancelada_por: por, vista_at: por ? c.vista_at ?? ahora : c.vista_at };
}

/** Aviso de cancelación: la última cita está cancelada y nadie lo vio. */
export function cancelacionSinVer(citas: CitaRow[]): CitaRow | null {
  const ult = citasUnicas(citas).pop();
  return ult && ult.estado === 'cancelada' && !ult.vista_at ? ult : null;
}

export async function marcarCancelacionVista(citaId: string, userEmail: string): Promise<string> {
  const ahora = new Date().toISOString();
  const { error } = await getSupabase().from('reclu_citas').update({ vista_at: ahora, vista_por: userEmail }).eq('id', citaId);
  if (error) throw new Error(`No se pudo marcar como visto: ${error.message}`);
  return ahora;
}

// Los únicos dos recruiters hoy. La columna es texto libre a propósito: si
// cambia el equipo se toca esta lista, no la base.
export const RECRUITERS = ['Orne', 'Belu'] as const;

export const CASILLA: Record<'AR' | 'UY', string> = { AR: 'talent@tuterapia.com.ar', UY: 'talent@tuterapia.com.uy' };

export const MOTIVOS = [
  'No contesta',
  'Fuera de plazo',
  'Propuesta económica',
  'Presencia',
  'No se presentó',
  'No cumple requisitos',
  'No pasó la entrevista',
  'Muy junior',
  'Desistió',
  'Otro',
];

export const MIN = ['Título habilitado', 'Proceso personal (1 año)', 'Experiencia clínica', 'Supervisión individual', '10 horas semanales'];

// Preguntas de la entrevista. true = ★, las que pesan: un "Mal" en
// cualquiera sugiere "No avanza". El tercero, si está, es la repregunta (↳).
// Las respuestas se guardan por posición: cambiar el texto no toca las
// evaluaciones hechas, pero agregar o sacar una pregunta sí las corre.
export const PREG: [string, boolean, string?][] = [
  ['¿Cómo llegaste a Tu Terapia y qué investigaste?', false],
  ['¿Qué buscás profesionalmente y cómo encaja TT?', false],
  ['Experiencia clínica, marco y práctica concreta', true],
  ['Formación y certificaciones posteriores', false],
  ['Terapia personal: hace cuánto e impacto', false],
  ['Supervisión: con quién, frecuencia, casos', true],
  [
    '¿Cómo manejás los momentos en que un proceso terapéutico no avanza como esperabas, o el paciente no muestra cambios visibles por un tiempo?',
    true,
    'Contame de una situación concreta donde te pasó eso. ¿Qué hiciste?',
  ],
  ['Derivaciones: cuándo un caso no es para vos', true],
  ['Qué necesitás seguir desarrollando', false],
  ['¿Tenés alguna pregunta sobre Tu Terapia?', false],
];
export const REQS = ['¿Llegó a horario?', '¿Monotributo activo (AR) / unipersonal y RUT (UY)?', '¿De acuerdo con honorarios y propuesta?'];
// Se confirman en la entrevista contra lo que puso en el form. Van a
// continuación de REQS (requisitos[3], [4]) y su nota a continuación de las
// preguntas (observaciones[10], [11]): por posición, siempre agregar al final.
export const CONFIRMA = [
  { q: '¿Mantiene la disponibilidad horaria?', campo: 'disponibilidad' },
  { q: '¿Mantiene la modalidad?', campo: 'modalidad' },
] as const;

export type Etapa = {
  k: EtapaK;
  t: string;
  que: string;
  // Mail que sale al avanzar DESDE esta etapa con su botón.
  mail: string | null;
  mailTipo: TipoMail | null;
  // La devolución sale sola solo desde estas (spec: Entrevista y Situacional).
  devol?: boolean;
  limT?: string;
  soloUY?: boolean;
  avanzar?: string;
};

export const ETAPAS: Etapa[] = [
  {
    k: 'propuesta',
    t: 'Propuesta enviada',
    que: 'AR: pasa a Entrevista cuando agenda. UY: espera el comprobante DGI. A los 7 días sin respuesta: alerta para nosotras (a la persona no le llega nada).',
    mail: null,
    mailTipo: null,
    limT: '7 días',
  },
  {
    k: 'agenda',
    t: 'Link de agenda',
    soloUY: true,
    que: 'Solo Uruguay. Ya mandó el comprobante DGI y le salió el link de agenda. Pasa a Entrevista cuando agenda. A los 7 días sin agendar: alerta para nosotras.',
    mail: null,
    mailTipo: null,
    limT: '7 días',
  },
  {
    k: 'entrevista',
    t: 'Entrevista',
    que: 'Completar la evaluación. Si pasa: situacional. Si queda en duda, se queda acá hasta que lo charlen.',
    mail: 'Próximo paso en el proceso de selección (situacional)',
    mailTipo: 'proximo',
    devol: true,
    avanzar: 'Pasó → situacional',
  },
  {
    k: 'situacional',
    t: 'Situacional',
    que: 'Responde el formulario situacional. Si no responde a tiempo, no hay recordatorio.',
    mail: 'Últimos pasos (Info plataforma y Especializaciones)',
    mailTipo: 'ultimos',
    devol: true,
    limT: 'próximo día hábil',
    avanzar: 'Avanza',
  },
  {
    k: 'ultimos',
    t: 'Últimos pasos',
    que: 'Info plataforma y Especializaciones. Se tilda cuando su mail aparece en cada planilla.',
    mail: 'Términos y Condiciones, más el sobre de DocuSign',
    mailTipo: 'tyc',
    limT: '24 h',
    avanzar: 'Enviar T&C',
  },
  {
    k: 'tyc',
    t: 'Términos y condiciones',
    que: 'Contrato enviado: se tilda a mano al mandar el sobre de DocuSign. Firmó · datos OK: un solo tilde, cuando llegó el aviso de sobre completado y los datos coinciden con Info plataforma. Pasar a Activar perfil no manda mail.',
    mail: null,
    mailTipo: null,
    limT: '48 h',
    avanzar: 'Activar perfil',
  },
  {
    k: 'activar',
    t: 'Activar perfil',
    que: 'Al tildar Perfil activado sale "Comienza la experiencia" (con los links de los grupos) y pasa sola a Comenzó. Los WhatsApp se tildan a mano en la ficha, después.',
    mail: 'Comienza la experiencia Tu Terapia',
    mailTipo: 'comienza',
    avanzar: 'Perfil activado',
  },
  { k: 'comenzo', t: 'Comenzó', que: 'Ya atiende. Queda acá 30 días, o hasta que se agenden los WhatsApp.', mail: null, mailTipo: null },
  {
    k: 'no_avanza',
    t: 'No avanza',
    que: 'Desde cualquier etapa, con motivo. El mail depende del motivo (se ve antes de confirmar). Acá queda 30 días; después se encuentra con el buscador.',
    mail: null,
    mailTipo: null,
  },
];
export const ETAPA = Object.fromEntries(ETAPAS.map((e) => [e.k, e])) as Record<EtapaK, Etapa>;
export const ORDEN: EtapaK[] = ETAPAS.map((e) => e.k);

export const TEXTO_MAIL: Record<TipoMail, string> = {
  propuesta: 'Propuesta',
  agenda_uy: 'Agendá tu meet · especial Uruguay',
  proximo: 'Próximo paso (situacional)',
  ultimos: 'Últimos pasos',
  tyc: 'Términos y Condiciones',
  comienza: 'Comienza la experiencia Tu Terapia',
  devolucion: 'Devolución del Proceso Tu Terapia',
  cierre_ausente: 'Cierre del proceso (no se presentó)',
  cierre_sin_respuesta: 'Cierre del proceso (sin respuesta)',
  cierre_desiste: 'Cierre del proceso (gracias por avisar)',
  devolucion_junior: 'Devolución (muy junior)',
};

/**
 * Qué mail sale al marcar No avanza. Antes salía siempre la devolución ("avanzamos
 * con otros perfiles"), también a quien no se presentó o no contestó, como si la
 * hubiéramos evaluado; y a quien no aceptó la propuesta no le llegaba nada.
 * - Decisión nuestra: la devolución, y solo desde Entrevista y Situacional
 *   (antes no hubo evaluación que devolver).
 * - Cierres: desde cualquier etapa.
 * - Otro: ninguno; si hace falta, a mano.
 */
export function mailNoAvanza(etapa: EtapaK, motivo: string): TipoMail | null {
  switch (motivo) {
    case 'No pasó la entrevista':
    case 'No cumple requisitos':
    case 'Presencia':
      return ETAPA[etapa]?.devol ? 'devolucion' : null;
    // Buen perfil al que le falta recorrido: devolución más cálida.
    case 'Muy junior':
      return ETAPA[etapa]?.devol ? 'devolucion_junior' : null;
    case 'No se presentó':
      return 'cierre_ausente';
    case 'No contesta':
    case 'Fuera de plazo':
      return 'cierre_sin_respuesta';
    case 'Propuesta económica':
    case 'Desistió':
      return 'cierre_desiste';
    default:
      return null;
  }
}

// ===== Fechas =====
const DIA = 86_400_000;
export const ARCHIVO = 30;

export function dias(desde: string | null | undefined, ahora = Date.now()): number | null {
  if (!desde) return null;
  return Math.max(0, Math.floor((ahora - Date.parse(desde)) / DIA));
}

export type TycControl = {
  msg: string;
  leida: boolean;
  error: string | null;
  items: { campo: string; estado: 'ok' | 'distinto' | 'vacio' | 'sin_dato' }[];
};

/** Una línea con lo que encontró en la constancia firmada. */
export function textoFirma(x: Proc): { t: string; k: 'ok' | 'warn' } | null {
  if (!x.tyc_firma_detectada_at) return null;
  const cuando = `Firmó en DocuSign ${fecha(x.tyc_firma_detectada_at)}`;
  const c = x.tyc_control;
  if (!c?.leida) return { t: `${cuando} · no pude leer la constancia, revisala a mano`, k: 'warn' };
  const mal = c.items.filter((i) => i.estado === 'distinto').map((i) => i.campo);
  const vacio = c.items.filter((i) => i.estado === 'vacio').map((i) => i.campo);
  if (mal.length) return { t: `${cuando} · no coincide: ${mal.join(', ')}`, k: 'warn' };
  if (vacio.length) return { t: `${cuando} · dejó vacío: ${vacio.join(', ')}`, k: 'warn' };
  const ok = c.items.filter((i) => i.estado === 'ok').map((i) => i.campo);
  return { t: `${cuando} · coinciden ${ok.join(', ') || 'los datos que se pueden comparar'}`, k: 'ok' };
}

export function fecha(iso: string | null | undefined, conHora = false): string {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  const f = d.toLocaleDateString('es-UY', { day: '2-digit', month: '2-digit' });
  return conHora ? `${f} ${d.toLocaleTimeString('es-UY', { hour: '2-digit', minute: '2-digit' })}` : f;
}

/** "Hoy 16:00", "Mañana 10:30", "Ayer 11:00" o "vie 19/12 10:00" (hora de quien mira). */
export function cuando(iso: string, ahora = Date.now()): string {
  const d = new Date(iso);
  const hora = d.toLocaleTimeString('es-UY', { hour: '2-digit', minute: '2-digit' });
  const dia = (t: number) => {
    const x = new Date(t);
    return Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / DIA;
  };
  const dif = dia(d.getTime()) - dia(ahora);
  if (dif === 0) return `Hoy ${hora}`;
  if (dif === 1) return `Mañana ${hora}`;
  if (dif === -1) return `Ayer ${hora}`;
  const sem = d.toLocaleDateString('es-UY', { weekday: 'short' }).replace('.', '');
  return `${sem} ${fecha(iso)} ${hora}`;
}

/**
 * Columna Entrevista: por día y horario. Las que ya pasaron quedan arriba solas
 * (son las que falta evaluar); las sin fecha (movidas a mano sin reserva), al final.
 */
export function porHoraDeEntrevista(a: Pick<Proc, 'entrevista_at'>, b: Pick<Proc, 'entrevista_at'>): number {
  const ta = a.entrevista_at ? Date.parse(a.entrevista_at) : Infinity;
  const tb = b.entrevista_at ? Date.parse(b.entrevista_at) : Infinity;
  return ta === tb ? 0 : ta < tb ? -1 : 1;
}

/** Fin del próximo día hábil (lun-vie) después de `desde`. Sin feriados. */
function finProximoHabil(desde: string): number {
  const d = new Date(desde);
  do d.setDate(d.getDate() + 1);
  while (d.getDay() === 0 || d.getDay() === 6);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

const LIMITE_MS: Partial<Record<EtapaK, number>> = { propuesta: 7 * DIA, agenda: 7 * DIA, ultimos: DIA, tyc: 2 * DIA };

export const faltaWpp = (x: Proc) => x.etapa === 'comenzo' && (!x.wpp_caro_at || !x.wpp_orne_at);

/** Comenzó y No avanza se ven 30 días; Comenzó sigue si falta un WhatsApp. */
export function archivada(x: Proc, ahora = Date.now()): boolean {
  if (x.etapa !== 'comenzo' && x.etapa !== 'no_avanza') return false;
  // Los importados no tienen fecha de etapa: cuenta desde que se cargaron.
  const d = dias(x.etapa_desde ?? x.created_at, ahora) ?? 0;
  // Los que vienen de la planilla sin fecha de etapa no tienen los WhatsApp
  // tildados en la Matrix: si no se exceptúan, Comenzó se llenaría con todos
  // los ingresos históricos.
  const importadoViejo = x.importado && !x.etapa_desde;
  return d > ARCHIVO && (!faltaWpp(x) || importadoViejo);
}

/**
 * Vencido = ámbar con ⏰, un solo nivel. El plazo corre solo mientras
 * esperamos a la persona: si ya respondió, la pelota la tiene Talent y no se
 * marca. Sin `etapa_desde` (importados) no hay cómo contar: no se marca.
 */
export function vencido(x: Proc, ahora = Date.now()): boolean {
  if (!x.etapa_desde) return false;
  if (x.etapa === 'comenzo') return faltaWpp(x) && (dias(x.etapa_desde, ahora) ?? 0) > ARCHIVO;
  if (x.etapa === 'situacional') return !x.situacional_at && ahora > finProximoHabil(x.etapa_desde);
  if (x.etapa === 'ultimos' && x.info_plataforma_at && x.especializaciones_at) return false;
  if (x.etapa === 'tyc' && x.tyc_firmado_at) return false;
  const lim = LIMITE_MS[x.etapa];
  return lim != null && ahora - Date.parse(x.etapa_desde) >= lim;
}

/** UY sin comprobante (y sin excepción) no puede seguir a situacional. */
export const faltaDgi = (x: Proc) => x.pais === 'UY' && !x.dgi_recibido_at && !x.dgi_excepcion;

// ===== Búsqueda =====
export const norm = (s: string | null | undefined) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

// ===== Bandeja: qué propone la Matrix =====
export type Propone = { k: 'g' | 'r'; t: string; razones: string[]; mirar: string[] };

export function propuesta(p: Postulacion, c: Cruce): Propone {
  const razones: string[] = [];
  const faltan = c.minimosQueFaltan;
  if (faltan.length) razones.push(`No cumple: ${faltan.join(', ')}.`);
  if (c.historial === 'baja_nuestra') razones.push('La desvinculamos nosotros.');
  if (faltan.length || c.historial === 'baja_nuestra') return { k: 'r', t: 'Propone: no avanza', razones, mirar: [] };
  const mirar: string[] = [];
  // El de las 10 horas se agregó después al form: vacío no frena, pero se mira.
  if (!String(p.diez_horas ?? '').trim()) mirar.push('No respondió si tiene 10 horas semanales.');
  if (c.historial === 'posible') mirar.push('Coincide por nombre con alguien que estuvo: confirmar si es la misma persona.');
  if (c.historial === 'activo') mirar.push('Ya atiende en Tu Terapia: ¿segunda cuenta o cambió de mail?');
  if (c.historial === 'baja_propia' || c.historial === 'baja') mirar.push('Ya estuvo en Tu Terapia y se fue: mirar el historial.');
  if (c.decisionPrevia?.decision === 'no_avanza') mirar.push('Ya se postuló y no avanzó: mirar qué cambió.');
  if (c.proceso && c.procesoPor === 'mail') mirar.push('Ya figura en la planilla Proceso y Contratos: puede que ya le hayan mandado la propuesta.');
  const sinHist = c.historial === 'nuevo' && !c.previas.length;
  return { k: 'g', t: 'Propone: avanza', razones: [`Cumple los mínimos${mirar.length || !sinHist ? '.' : ' y no tiene historial.'}`], mirar };
}

// ===== Bandeja: postulaciones que ya tienen resultado =====
// Antes del tablero, Talent decidía en la planilla Proceso y Contratos: ~1700
// postulaciones históricas quedaban "sin decisión" aunque la persona hubiera
// entrado o se hubiera ido. Esas no son para revisar: se muestra dónde quedó.
// Solo con coincidencia por mail (por nombre hay homónimos: eso se mira).
// Desde que arrancó el tablero se decide en la Matrix: una postulación nueva
// de alguien que figura en la planilla es alguien que vuelve, y se revisa.
export const TABLERO_DESDE = '2026-12-11';
const TXT_PLANILLA: Record<string, string> = {
  entrevista: 'Entrevista',
  proximos_pasos: 'Próximos pasos',
  ultimos_pasos: 'Últimos pasos',
  contrato: 'Contrato',
  otro: 'otro estado',
};
export function resultado(p: Postulacion, c: Cruce): { t: string; k: 'g' | 'y' | 'r' } | null {
  const dia = p.postulado_at.slice(0, 10);
  // Por nombre solo cuenta si el alta llegó dentro de los 6 meses de la
  // postulación: así es casi seguro la misma persona que se postuló con un
  // mail y atiende con otro (pasaba con 34 personas: gmail en el form,
  // hotmail en la plataforma), y no un homónimo que entró años después.
  const porNombre =
    c.coincide === 'nombre' && !!c.ter?.inicio && (Date.parse(c.ter.inicio) - Date.parse(dia)) / 86_400_000 <= 180;
  if (c.entroDespues && c.ter && (c.coincide === 'mail' || porNombre)) {
    const nota = c.coincide === 'nombre' ? ' · por nombre' : '';
    // La salida va primero: el CSV puede seguir diciendo "activo" después de la baja.
    if (c.salio || !c.ter.activo) {
      const f = c.salio?.fecha ?? c.ter.fecha_baja;
      return { t: `Ingresó · se fue${f ? ` (${fecha(f)})` : ''}${nota}`, k: 'y' };
    }
    return { t: `Ingresó · atiende${nota}`, k: 'g' };
  }
  if (c.perfilEntro) return { t: 'Ingresó · ya no está', k: 'y' };
  // Una baja cargada (form de desvinculación, por mail o CUIT) posterior a la
  // postulación quiere decir que entró, aunque no esté en el CSV.
  if (c.salio && !c.ter) return { t: `Ingresó · se fue${c.salio.fecha ? ` (${fecha(c.salio.fecha)})` : ''}`, k: 'y' };
  // La planilla por nombre también cuenta: muchas filas tienen otro mail que
  // el del form (o ninguno). Es en el mismo país y se aclara.
  if (dia < TABLERO_DESDE && c.proceso) {
    const nota = c.procesoPor === 'nombre' ? ' · por nombre' : '';
    const e = c.proceso.estado;
    if (e === 'comienza') return { t: `Comenzó (planilla)${nota}`, k: 'g' };
    if (e === 'no_avanza') return { t: `No avanzó (planilla)${nota}`, k: 'r' };
    return { t: `En proceso en la planilla: ${TXT_PLANILLA[e] ?? e}${nota}`, k: 'y' };
  }
  return null;
}

// ===== Entrevista: decisión sugerida =====
// La misma regla de la planilla: requisito sin cumplir → revisar; "Mal" en una
// ★ o 2 "Mal" → No avanza; 1 "Mal" o 3 "A revisar" → En duda; si no, Avanza.
export function sugerida(ev: Pick<Entrev, 'requisitos' | 'preguntas'> | null): { t: string; k: '' | 'g' | 'y' | 'r' } {
  // Que cambie el horario o la modalidad no es un requisito sin cumplir.
  const r = (ev?.requisitos ?? []).slice(0, REQS.length);
  const q = ev?.preguntas ?? [];
  const marcadas = q.filter((x) => x != null).length;
  if (!marcadas && !r.some((x) => x != null)) return { t: '—', k: '' };
  if (r.some((x) => x === 0)) return { t: 'Falta un requisito', k: 'y' };
  const mal = q.filter((x) => x === 2).length;
  const amar = q.filter((x) => x === 1).length;
  if (q.some((x, i) => x === 2 && PREG[i]?.[1])) return { t: 'No avanza', k: 'r' };
  if (mal >= 2) return { t: 'No avanza', k: 'r' };
  if (mal >= 1 || amar >= 3) return { t: 'En duda', k: 'y' };
  return { t: 'Avanza', k: 'g' };
}

// ===== Escrituras =====
export class Conflicto extends Error {}

/**
 * Cuándo sale la devolución: 3 horas después, para que no parezca decidida en
 * la misma llamada (y dé margen a arrepentirse). Nunca de noche: si cae fuera
 * de 9 a 20 (hora de AR y UY, las dos UTC-3 todo el año), sale a las 9.
 */
export const DEMORA_DEVOLUCION_H = 3;
export function horaDevolucion(ahora = Date.now()): Date {
  const UTC3 = 3 * 3600_000;
  const t = new Date(ahora + DEMORA_DEVOLUCION_H * 3600_000 - UTC3); // "hora local" leída con getUTC*
  const h = t.getUTCHours();
  if (h >= 20) {
    t.setUTCDate(t.getUTCDate() + 1);
    t.setUTCHours(9, 0, 0, 0);
  } else if (h < 9) t.setUTCHours(9, 0, 0, 0);
  return new Date(t.getTime() + UTC3);
}

export async function cancelarMail(id: string) {
  const { data, error } = await getSupabase().rpc('cancelar_mail_pendiente', { p_id: id });
  if (error) throw new Error(`No se pudo frenar el mail: ${error.message}`);
  if (!data) throw new Conflicto('Ese mail ya salió o ya se había frenado.');
}

export async function encolarMail(
  x: Pick<Proc, 'id' | 'pais' | 'email' | 'nombre' | 'recruiter'>,
  tipo: TipoMail,
  userEmail: string,
  salirDesde: Date | null = null,
) {
  if (!x.email) throw new Error(`No tiene mail cargado: el mail "${TEXTO_MAIL[tipo]}" no se pudo anotar.`);
  // Sin modo_prueba: lo pone la base (true). Ver el comentario de arriba.
  const { error } = await getSupabase()
    .from('reclu_mails')
    .insert({
      proceso_id: x.id,
      pais: x.pais,
      tipo,
      para: x.email,
      nombre: x.nombre,
      recruiter: x.recruiter,
      pedido_por: userEmail,
      salir_desde: salirDesde?.toISOString() ?? null,
    });
  if (error) throw new Error(`No se pudo anotar el mail "${TEXTO_MAIL[tipo]}": ${error.message}`);
}

/** El hilo en la casilla del país; authuser elige la cuenta si hay varias abiertas. */
export function linkHilo(r: Pick<RespRow, 'pais' | 'thread_id'>): string {
  return `https://mail.google.com/mail/u/?authuser=${encodeURIComponent(CASILLA[r.pais])}#all/${r.thread_id}`;
}

/** Marca como vistas las respuestas sin ver de una persona. Devuelve la hora usada. */
export async function marcarRespuestasVistas(procesoId: string, userEmail: string): Promise<string> {
  const ahora = new Date().toISOString();
  const { error } = await getSupabase()
    .from('reclu_respuestas')
    .update({ vista_at: ahora, vista_por: userEmail })
    .eq('proceso_id', procesoId)
    .is('vista_at', null);
  if (error) throw new Error(`No se pudo marcar como visto: ${error.message}`);
  return ahora;
}

/**
 * Cambia de etapa solo si sigue en la que vemos: dos personas con el tablero
 * abierto pueden apretar a la vez, y sin el `.eq('etapa', …)` la segunda
 * pisaría a la primera y mandaría el mail dos veces. Si no se actualizó
 * ninguna fila, tira Conflicto y quien llama recarga.
 */
export async function moverEtapa(
  x: Proc,
  a: EtapaK,
  userEmail: string,
  opts: { extra?: Partial<Proc>; motivo?: string | null; mail?: TipoMail | null; salirDesde?: Date | null } = {},
): Promise<Proc> {
  // Antes de mover: si el mail no se puede anotar, mejor no mover (si no,
  // queda en la etapa nueva sin el mail que le correspondía).
  if (opts.mail && !x.email) throw new Error(`${x.nombre} no tiene mail cargado: no se movió. Cargalo en la ficha.`);
  const sb = getSupabase();
  const { data, error } = await sb
    .from('reclu_procesos')
    .update({ ...(opts.extra ?? {}), etapa: a, etapa_desde: new Date().toISOString(), actualizado_por: userEmail })
    .eq('id', x.id)
    .eq('etapa', x.etapa)
    .select('*');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new Conflicto('Alguien la movió recién. Se recargó el tablero: fijate dónde quedó.');
  const nuevo = data[0] as Proc;
  const { error: em } = await sb
    .from('reclu_movimientos')
    .insert({ proceso_id: x.id, de_etapa: x.etapa, a_etapa: a, motivo: opts.motivo ?? null, hecho_por: userEmail });
  if (em) throw new Error(`Se movió, pero no quedó en el historial: ${em.message}`);
  if (opts.mail) await encolarMail(nuevo, opts.mail, userEmail, opts.salirDesde ?? null);
  // Moverla es haberla atendido: el aviso de "Respondió" se apaga. Si falla
  // no importa, queda prendido y se marca a mano.
  await marcarRespuestasVistas(x.id, userEmail).catch(() => undefined);
  return nuevo;
}

/** Cambios dentro de la etapa (tildes, links, teléfono). */
export async function actualizar(x: Proc, cambios: Partial<Proc>, userEmail: string): Promise<Proc> {
  const { data, error } = await getSupabase()
    .from('reclu_procesos')
    .update({ ...cambios, actualizado_por: userEmail })
    .eq('id', x.id)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data as Proc;
}

/**
 * Bandeja → Orne/Belu. Primero el proceso: el índice único por postulación
 * frena el doble click (o a dos personas a la vez) antes de que salga el
 * mail dos veces.
 */
export async function avanzarPostulacion(
  p: Postulacion,
  recruiter: string,
  comentario: string,
  userEmail: string,
): Promise<{ proc: Proc; decision: unknown }> {
  const sb = getSupabase();
  if (p.pais !== 'AR' && p.pais !== 'UY') throw new Error('Solo se procesan postulaciones de Argentina y Uruguay.');
  const { data: proc, error: ep } = await sb
    .from('reclu_procesos')
    .insert({
      postulacion_id: p.id,
      pais: p.pais,
      nombre: p.nombre,
      email: p.email,
      recruiter,
      etapa: 'propuesta',
      etapa_desde: new Date().toISOString(),
      actualizado_por: userEmail,
    })
    .select('*')
    .single();
  if (ep) {
    if (ep.code === '23505') throw new Conflicto('Esta postulación ya está en proceso (la pasó otra persona). Se recargó.');
    throw new Error(ep.message);
  }
  const { data: dec, error: ed } = await sb
    .from('postulacion_decisiones')
    .insert({ postulacion_id: p.id, decision: 'avanza', motivo: `Avanza con ${recruiter}`, comentario: comentario.trim() || null, decidido_por: userEmail })
    .select('id,postulacion_id,decision,motivo,comentario,decidido_por,created_at')
    .single();
  if (ed) throw new Error(`Quedó en proceso, pero no se guardó la decisión: ${ed.message}`);
  const { error: em } = await sb
    .from('reclu_movimientos')
    .insert({ proceso_id: (proc as Proc).id, de_etapa: null, a_etapa: 'propuesta', hecho_por: userEmail });
  if (em) throw new Error(`Quedó en proceso, pero no en el historial: ${em.message}`);
  await encolarMail(proc as Proc, 'propuesta', userEmail);
  return { proc: proc as Proc, decision: dec };
}

/** "Que la mire Belu / Orne": una por postulación, se pisa si se la vuelven a pasar. */
export type ConsultaRow = { postulacion_id: string; para: string; nota: string | null; pedido_por: string; created_at: string };

export async function pasarConsulta(postulacionId: string, para: string, nota: string, userEmail: string) {
  const { data, error } = await getSupabase()
    .from('reclu_consultas')
    .upsert(
      { postulacion_id: postulacionId, para, nota: nota.trim() || null, pedido_por: userEmail, created_at: new Date().toISOString() },
      { onConflict: 'postulacion_id' },
    )
    .select('postulacion_id,para,nota,pedido_por,created_at')
    .single();
  if (error) throw new Error(error.message);
  return data as ConsultaRow;
}

export async function quitarConsulta(postulacionId: string) {
  const { error } = await getSupabase().from('reclu_consultas').delete().eq('postulacion_id', postulacionId);
  if (error) throw new Error(error.message);
}

export async function noAvanzaPostulacion(p: Postulacion, motivo: string, comentario: string, userEmail: string) {
  const { data, error } = await getSupabase()
    .from('postulacion_decisiones')
    .insert({ postulacion_id: p.id, decision: 'no_avanza', motivo, comentario: comentario.trim() || null, decidido_por: userEmail })
    .select('id,postulacion_id,decision,motivo,comentario,decidido_por,created_at')
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function guardarEntrevista(e: Omit<Entrev, 'updated_at'>) {
  const { error } = await getSupabase().from('reclu_entrevistas').upsert(e, { onConflict: 'proceso_id' });
  if (error) throw new Error(error.message);
}

/** Link de Drive → reproductor embebido (para verlo sin abrir Drive). */
export function drivePreview(url: string | null | undefined): string | null {
  const u = String(url ?? '').trim().split(/[\s,]+/)[0];
  const m = u.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=)([\w-]{10,})/);
  return m ? `https://drive.google.com/file/d/${m[1]}/preview` : null;
}

export const esLink = (s: string | null | undefined) => /^https?:\/\//i.test(String(s ?? '').trim());
export const primerLink = (s: string) => s.trim().split(/[\s,]+/)[0];

// ===== Pasar el proceso a la otra recruiter =====
// Cuando una tiene la agenda llena se pasan entrevistas (la invita al evento).
// El proceso pasa con un botón y queda en el historial como un movimiento sin
// cambio de etapa (de_etapa = a_etapa), con el motivo "Pasó de X a Y".

export const esTraspaso = (m: Pick<Mov, 'de_etapa' | 'a_etapa'>) => m.de_etapa != null && m.de_etapa === m.a_etapa;

const TRASPASO = /^Pasó de (\S+) a (\S+)/;

/** Quién tenía el proceso en un momento dado (para "Hecha con" de la entrevista). */
export function recruiterEn(x: Pick<Proc, 'recruiter'>, movs: Mov[], t: string): string {
  const despues = movs
    .filter((m) => esTraspaso(m) && m.created_at > t)
    .sort((a, b) => (a.created_at < b.created_at ? -1 : 1))[0];
  return (despues && TRASPASO.exec(despues.motivo ?? '')?.[1]) || x.recruiter;
}

/**
 * La otra recruiter está invitada a la entrevista: el mismo evento apareció
 * también en su agenda. Devuelve esa cita (para poder apagar el aviso con
 * "Sigue con X") o null.
 */
export function otraInvitada(x: Pick<Proc, 'recruiter'>, citas: CitaRow[]): CitaRow | null {
  const primeras = new Set(citasUnicas(citas).map((c) => c.id));
  return (
    citas.find((c) => !primeras.has(c.id) && c.estado === 'reservada' && c.recruiter !== x.recruiter && !c.vista_at) ?? null
  );
}

/** "Sigue con X": la otra solo acompaña, se apaga el aviso. */
export async function ignorarInvitada(c: CitaRow, userEmail: string): Promise<CitaRow> {
  const ahora = new Date().toISOString();
  const { error } = await getSupabase().from('reclu_citas').update({ vista_at: ahora, vista_por: userEmail }).eq('id', c.id);
  if (error) throw new Error(`No se pudo guardar: ${error.message}`);
  return { ...c, vista_at: ahora };
}

export async function pasarRecruiter(x: Proc, a: string, nota: string, userEmail: string): Promise<Proc> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('reclu_procesos')
    .update({ recruiter: a, actualizado_por: userEmail })
    .eq('id', x.id)
    .eq('recruiter', x.recruiter)
    .select('*');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new Conflicto('Alguien la cambió recién. Se recargó el tablero: fijate con quién quedó.');
  const motivo = `Pasó de ${x.recruiter} a ${a}${nota.trim() ? `: ${nota.trim()}` : ''}`;
  const { error: em } = await sb.from('reclu_movimientos').insert({ proceso_id: x.id, de_etapa: x.etapa, a_etapa: x.etapa, motivo, hecho_por: userEmail });
  if (em) throw new Error(`Se pasó, pero no quedó en el historial: ${em.message}`);
  return data[0] as Proc;
}
