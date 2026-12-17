'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import type { PaisFilter } from '@/lib/types';
import {
  cruzar,
  type BajaHist,
  type DecisionRow,
  type DesvRow,
  type FantasmeoRow,
  type MultaRow,
  type PerfilPlat,
  type Postulacion,
  type ProcesoRow,
  type Ter,
} from '@/lib/reclutamiento';
import { Bandeja } from './Bandeja';
import { Board } from './Board';
import { FichaProceso } from './FichaProceso';
import { Metricas } from './Metricas';
import { ETAPA, Conflicto, archivada, dias, fecha, norm, type Entrev, type MailRow, type Mov, type Proc, type RespRow, type CitaRow, type ConsultaRow } from './datos';
import './tablero.css';

/**
 * Solapa Reclutamiento: bandeja de revisión, tablero por etapas y métricas.
 * Reglas: docs/reclutamiento-tablero.md. Diseño: maqueta v16 (link en el doc).
 *
 * Reemplaza a components/ReclutamientoView.tsx (queda en el repo como vuelta
 * atrás). De la vieja se conserva la carga y el cruce con quienes ya
 * estuvieron (lib/reclutamiento.ts): el cruce no se guarda, se arma cada vez,
 * así una baja nueva o el CSV del mes se ven enseguida.
 */

const PAGINA = 1000;
const COLS_POST =
  'id,postulado_at,pais,pais_texto,nombre,email,cuit,titulo,proceso_personal,experiencia_clinica,supervision,diez_horas,estado_planilla,zona:respuestas->>zona,modalidad:respuestas->>modalidad';

// Siempre con orden hasta una clave única: sin un orden único, al paginar de a
// 1000 se pueden repetir o saltear filas. `reclu_entrevistas` no tiene `id`
// (su clave es proceso_id): pedirle `id` rompía la carga de toda la solapa.
async function leerTodo<T>(tabla: string, columnas: string, orden?: string, clave = 'id'): Promise<T[]> {
  const sb = getSupabase();
  const out: T[] = [];
  for (let i = 0; ; i += PAGINA) {
    const { data, error } = await sb
      .from(tabla)
      .select(columnas)
      .order(orden ?? clave, { ascending: false })
      .order(clave, { ascending: false })
      .range(i, i + PAGINA - 1);
    if (error) throw new Error(`${tabla}: ${error.message}`);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGINA) break;
  }
  return out;
}

type Vista = 'revision' | 'tablero' | 'metricas';
const VISTAS: Vista[] = ['revision', 'tablero', 'metricas'];

// Dónde está parada cada una queda en la dirección de la página
// (#reclu/<vista>[/p/<postulación>][/f/<proceso>]): al recargar, o al abrir un
// link que alguien mandó, se vuelve al mismo caso en vez de a la portada.
type Lugar = { vista: Vista; actual: string | null; ficha: string | null };
function leerLugar(): Lugar {
  const partes = (typeof window === 'undefined' ? '' : window.location.hash).replace(/^#/, '').split('/');
  const lugar: Lugar = { vista: 'revision', actual: null, ficha: null };
  if (partes[0] !== 'reclu') return lugar;
  if (VISTAS.includes(partes[1] as Vista)) lugar.vista = partes[1] as Vista;
  for (let i = 2; i + 1 < partes.length; i += 2) {
    if (partes[i] === 'p') lugar.actual = decodeURIComponent(partes[i + 1]);
    if (partes[i] === 'f') lugar.ficha = decodeURIComponent(partes[i + 1]);
  }
  return lugar;
}

/** Lo que los hijos necesitan para escribir y avisar. */
export type Ctx = {
  userEmail: string | undefined;
  toast: (t: string, mal?: boolean) => void;
  // Error de una escritura: si fue un choque con otra persona, recarga.
  fallo: (e: unknown) => void;
  recargarProcesos: () => Promise<void>;
  agregarDecision: (d: DecisionRow) => void;
  agregarProc: (p: Proc) => void;
  setProc: (p: Proc) => void;
  // Apaga en pantalla el aviso de "Respondió" (la base ya se marcó).
  respuestasVistas: (procesoId: string, cuando: string) => void;
  // Apaga en pantalla el aviso de cancelación de una cita.
  citaVista: (citaId: string, cuando: string) => void;
  // Reemplaza una cita en pantalla (después de marcar "Fue la reclu").
  setCita: (c: CitaRow) => void;
  abrirFicha: (id: string, pedirMotivo?: boolean) => void;
  cerrarFicha: () => void;
};

export function Tablero({ pais, userEmail }: { pais: PaisFilter; userEmail?: string }) {
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [posts, setPosts] = useState<Postulacion[]>([]);
  const [decisiones, setDecisiones] = useState<DecisionRow[]>([]);
  const [base, setBase] = useState<{
    ters: Ter[];
    desvs: DesvRow[];
    multas: MultaRow[];
    fants: FantasmeoRow[];
    bajas: BajaHist[];
    procs: ProcesoRow[];
    perfiles: PerfilPlat[];
  }>({ ters: [], desvs: [], multas: [], fants: [], bajas: [], procs: [], perfiles: [] });
  const [procs, setProcs] = useState<Proc[]>([]);
  const [movs, setMovs] = useState<Mov[]>([]);
  const [mails, setMails] = useState<MailRow[]>([]);
  const [entrevs, setEntrevs] = useState<Entrev[]>([]);
  const [resps, setResps] = useState<RespRow[]>([]);
  const [citas, setCitas] = useState<CitaRow[]>([]);
  const [consultas, setConsultas] = useState<Map<string, ConsultaRow>>(new Map());
  // La primera lectura ya la hace cargar(): el intervalo recarga desde la segunda.
  const primeraVuelta = useRef(true);

  const [lugar0] = useState(leerLugar);
  const [vista, setVista] = useState<Vista>(lugar0.vista);
  const [actual, setActual] = useState<string | null>(lugar0.actual);
  const [ficha, setFicha] = useState<{ id: string; pedirMotivo: boolean } | null>(
    lugar0.ficha ? { id: lugar0.ficha, pedirMotivo: false } : null,
  );
  useEffect(() => {
    let h = `#reclu/${vista}`;
    if (vista === 'revision' && actual) h += `/p/${encodeURIComponent(actual)}`;
    if (ficha) h += `/f/${encodeURIComponent(ficha.id)}`;
    // replaceState: no llena el historial con cada click.
    if (window.location.hash !== h) window.history.replaceState(null, '', h);
  }, [vista, actual, ficha]);
  const [toastTxt, setToastTxt] = useState<{ t: string; mal: boolean } | null>(null);
  const toastT = useRef<ReturnType<typeof setTimeout>>();

  const toast = useCallback((t: string, mal = false) => {
    setToastTxt({ t, mal });
    clearTimeout(toastT.current);
    toastT.current = setTimeout(() => setToastTxt(null), mal ? 6000 : 3200);
  }, []);

  // Lo del proceso (chico) se recarga solo, sin volver a traer las ~1700
  // postulaciones y todo el cruce.
  const recargarProcesos = useCallback(async () => {
    const [p, m, ml, e] = await Promise.all([
      leerTodo<Proc>('reclu_procesos', '*', 'created_at'),
      leerTodo<Mov>('reclu_movimientos', 'id,proceso_id,de_etapa,a_etapa,motivo,hecho_por,created_at', 'created_at'),
      leerTodo<MailRow>('reclu_mails', 'id,proceso_id,pais,tipo,para,recruiter,estado,error,intentos,pedido_por,created_at,enviado_at,salir_desde', 'created_at'),
      leerTodo<Entrev>('reclu_entrevistas', 'proceso_id,requisitos,preguntas,observaciones,decision_final,actualizado_por,updated_at', 'proceso_id', 'proceso_id'),
    ]);
    setProcs(p);
    setMovs(m);
    setMails(ml);
    setEntrevs(e);
  }, []);

  // Las respuestas llegan solas mientras el tablero está abierto (el script
  // las anota cada 5 minutos): se vuelven a leer cada minuto. Si la tabla no está o
  // falla, el tablero anda igual, sin avisos.
  // Lo mismo con las citas de las agendas y con los procesos: una reserva
  // nueva (la mueve a Entrevista) o una respuesta al situacional (la tilda)
  // se escriben desde el servidor, y el tablero tiene que mostrarlas sin
  // recargar la página.
  const leerRespuestas = useCallback(async () => {
    const [r, c] = await Promise.all([
      leerTodo<RespRow>('reclu_respuestas', 'id,proceso_id,pais,thread_id,recibida_at,con_adjunto,rebote,vista_at,vista_por', 'recibida_at').catch(() => null),
      leerTodo<CitaRow>('reclu_citas', '*', 'created_at').catch(() => null),
    ]);
    if (r) setResps(r);
    if (c) {
      setCitas(c);
    }
    if (primeraVuelta.current) primeraVuelta.current = false;
    else await recargarProcesos().catch(() => undefined);
  }, [recargarProcesos]);
  // Cada minuto mientras se mira, y en el momento al volver a la pestaña: lo
  // que tildan los scripts aparece sin recargar la página.
  useEffect(() => {
    leerRespuestas();
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') leerRespuestas();
    }, 60 * 1000);
    const alVolver = () => {
      if (document.visibilityState === 'visible') leerRespuestas();
    };
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', alVolver);
    };
  }, [leerRespuestas]);

  const cargar = useCallback(async () => {
    setError(null);
    try {
      const [p, d, ters, desvs, multas, fants, bajas, procsViejos, perfiles] = await Promise.all([
        leerTodo<Postulacion>('postulaciones', COLS_POST, 'postulado_at'),
        leerTodo<DecisionRow>('postulacion_decisiones', 'id,postulacion_id,decision,motivo,comentario,decidido_por,created_at'),
        leerTodo<Ter>('therapists', 'id,nombre,pais,email,activo,inicio,fecha_baja,motivo_baja'),
        leerTodo<DesvRow>('desvinculaciones', 'therapist_id,motivo,desvinculado_at,cancelada_at,nota,created_at'),
        leerTodo<MultaRow>('multas', 'therapist_id,monto,moneda,anulada_el,pago_confirmado_el'),
        leerTodo<FantasmeoRow>('fantasmeos', 'therapist_id,desde,hasta,motivo'),
        leerTodo<BajaHist>('bajas_historicas', 'id,fuente,pais,nombre,email,cuit,fecha,anio,quien,motivo'),
        // Si falla (la planilla todavía no se sincronizó), el resto anda igual.
        leerTodo<ProcesoRow>('procesos', 'id,pais,fila,mes,nombre,emails,recruiter,estado,estado_texto,fecha_ingreso').catch(() => [] as ProcesoRow[]),
        leerTodo<PerfilPlat>('perfiles_plataforma', 'id,pais,nombre,email').catch(() => [] as PerfilPlat[]),
        recargarProcesos(),
      ]);
      // Aparte y sin frenar la carga: si la tabla no está, la bandeja anda sin consultas.
      leerTodo<ConsultaRow>('reclu_consultas', 'postulacion_id,para,nota,pedido_por,created_at', 'created_at', 'postulacion_id')
        .then((cs) => setConsultas(new Map(cs.map((x) => [x.postulacion_id, x]))))
        .catch(() => undefined);
      setPosts(p);
      setDecisiones(d);
      setBase({ ters, desvs, multas, fants, bajas, procs: procsViejos, perfiles });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar');
    } finally {
      setCargando(false);
    }
  }, [recargarProcesos]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const cruces = useMemo(
    () => cruzar(posts, decisiones, base.ters, base.desvs, base.multas, base.fants, base.bajas, base.procs, base.perfiles),
    [posts, decisiones, base],
  );

  // Una fila por persona: la postulación más nueva. Si no, quien se postuló
  // tres veces aparece tres veces en la bandeja.
  const ultimas = useMemo(() => {
    const vistas = new Set<string>();
    const out: Postulacion[] = [];
    for (const p of posts) {
      if (vistas.has(p.id)) continue;
      cruces.get(p.id)?.previas.forEach((q) => vistas.add(q.id));
      out.push(p);
    }
    return out;
  }, [posts, cruces]);

  // Chile cerró: las de otros países no entran a la bandeja (no hay casilla
  // ni recruiter para mandarles la propuesta).
  const postsPais = useMemo(
    () => ultimas.filter((p) => (p.pais === 'AR' || p.pais === 'UY') && (pais === 'T' || p.pais === pais)),
    [ultimas, pais],
  );
  const procPorPost = useMemo(() => new Set(procs.map((x) => x.postulacion_id).filter(Boolean) as string[]), [procs]);
  const decPorPost = useMemo(() => {
    const m = new Map<string, DecisionRow>();
    for (const d of decisiones) {
      const prev = m.get(d.postulacion_id);
      if (!prev || d.created_at > prev.created_at) m.set(d.postulacion_id, d);
    }
    return m;
  }, [decisiones]);
  // "Sin decidir" también excluye a quien ya tiene proceso: si la decisión no
  // llegó a guardarse, igual no tiene que volver a la bandeja.
  const decision = useCallback(
    (id: string) => decPorPost.get(id) ?? (procPorPost.has(id) ? ({ decision: 'avanza', motivo: 'En proceso' } as DecisionRow) : null),
    [decPorPost, procPorPost],
  );
  const procsPais = useMemo(() => procs.filter((x) => pais === 'T' || x.pais === pais), [procs, pais]);

  // Modalidad y ubicación, del form de Requisitos: para buscar perfiles cuando
  // hace falta gente presencial en una zona. Filtran Para revisar y el tablero
  // (no Métricas). Ubicación es texto libre: busca lo que escribieron.
  const [modalidad, setModalidad] = useState('');
  const [ubicacion, setUbicacion] = useState('');
  const filtraPost = useCallback(
    (p: Postulacion | undefined) => {
      if (!modalidad && !norm(ubicacion.trim())) return true;
      if (!p) return false;
      if (modalidad && !norm(p.modalidad ?? '').startsWith(norm(modalidad))) return false;
      const u = norm(ubicacion.trim());
      return !u || norm(p.zona ?? '').includes(u);
    },
    [modalidad, ubicacion],
  );
  const postsFiltro = useMemo(() => postsPais.filter((p) => filtraPost(p)), [postsPais, filtraPost]);
  const postPorId = useMemo(() => new Map(posts.map((p) => [p.id, p])), [posts]);
  // Los importados de la planilla no tienen postulación: con filtro no aparecen.
  const procsFiltro = useMemo(
    () => procsPais.filter((x) => filtraPost(x.postulacion_id ? postPorId.get(x.postulacion_id) : undefined)),
    [procsPais, filtraPost, postPorId],
  );

  const ctx: Ctx = {
    userEmail,
    toast,
    fallo: (e) => {
      if (e instanceof Conflicto) {
        recargarProcesos();
        toast(e.message, true);
      } else toast(e instanceof Error ? e.message : 'No se pudo guardar.', true);
    },
    recargarProcesos,
    agregarDecision: (d) => setDecisiones((prev) => [...prev, d]),
    agregarProc: (p) => {
      setProcs((prev) => [p, ...prev]);
      // El mail y el movimiento recién anotados, para que la ficha los muestre.
      recargarProcesos();
    },
    setProc: (p) => {
      // Si cambió de etapa, moverEtapa ya marcó las respuestas como vistas.
      if (procs.find((x) => x.id === p.id)?.etapa !== p.etapa) ctx.respuestasVistas(p.id, new Date().toISOString());
      setProcs((prev) => prev.map((x) => (x.id === p.id ? p : x)));
    },
    citaVista: (id, cuando) => setCitas((prev) => prev.map((c) => (c.id === id ? { ...c, vista_at: cuando } : c))),
    setCita: (cita) => setCitas((prev) => prev.map((c) => (c.id === cita.id ? cita : c))),
    respuestasVistas: (id, cuando) =>
      setResps((prev) => prev.map((r) => (r.proceso_id === id && !r.vista_at ? { ...r, vista_at: cuando, vista_por: userEmail ?? null } : r))),
    abrirFicha: (id, pedirMotivo = false) => setFicha({ id, pedirMotivo }),
    cerrarFicha: () => setFicha(null),
  };

  // ===== Buscador =====
  // Busca en todo: bandeja, tablero y lo archivado. Sin tildes ni mayúsculas.
  const [q, setQ] = useState('');
  const [qAbierto, setQAbierto] = useState(false);
  const resultados = useMemo(() => {
    const t = norm(q.trim());
    if (t.length < 2) return [];
    const td = t.replace(/\D/g, '');
    const hit = (n: string, mail: string | null, tel?: string | null) =>
      norm(n).includes(t) || norm(mail).includes(t) || (td.length >= 3 && String(tel ?? '').replace(/\D/g, '').includes(td));
    const enT = procs
      .filter((x) => hit(x.nombre, x.email, x.telefono))
      .map((x) => ({
        tipo: 't' as const,
        id: x.id,
        n: x.nombre,
        p: x.pais,
        txt: `${ETAPA[x.etapa].t}${x.etapa === 'no_avanza' && x.motivo_no_avanza ? ` · ${x.motivo_no_avanza}` : ''} · ${x.recruiter}${
          archivada(x) ? ` · archivada, hace ${dias(x.etapa_desde ?? x.created_at)} días` : ''
        }`,
      }));
    const conProc = new Set(procs.map((x) => x.postulacion_id));
    // Solo las del país elegido arriba: la bandeja muestra ese país.
    const enP = postsPais
      .filter((p) => !conProc.has(p.id) && hit(p.nombre, p.email))
      .map((p) => {
        const d = decPorPost.get(p.id);
        return {
          tipo: 'p' as const,
          id: p.id,
          n: p.nombre,
          p: p.pais as string,
          txt: d ? `${d.decision === 'avanza' ? 'Avanza' : 'No avanza'} · ${d.motivo}` : `Para revisar · se postuló el ${fecha(p.postulado_at)}`,
        };
      });
    return [...enT, ...enP].slice(0, 8);
  }, [q, procs, postsPais, decPorPost]);

  function elegir(r: (typeof resultados)[number]) {
    setQ('');
    setQAbierto(false);
    if (r.tipo === 't') setFicha({ id: r.id, pedirMotivo: false });
    else {
      setVista('revision');
      setActual(r.id);
    }
  }

  const nRev = useMemo(
    () => postsPais.filter((p) => !decision(p.id) && Date.parse(p.postulado_at) >= Date.now() - 30 * 86_400_000).length,
    [postsPais, decision],
  );
  const nTab = procsPais.filter((x) => x.etapa !== 'comenzo' && x.etapa !== 'no_avanza').length;

  const procFicha = ficha ? procs.find((x) => x.id === ficha.id) ?? null : null;
  const postFicha = procFicha?.postulacion_id ? posts.find((p) => p.id === procFicha.postulacion_id) ?? null : null;

  if (cargando) return <div className="empty-wrap">Cargando reclutamiento…</div>;

  return (
    <div className="rt">
      <div className="rt-head">
        <nav className="rt-nav" aria-label="Vistas">
          {(
            [
              ['revision', 'Para revisar', nRev],
              ['tablero', 'Proceso por etapas', nTab],
              ['metricas', 'Métricas', null],
            ] as [Vista, string, number | null][]
          ).map(([k, t, n]) => (
            <button key={k} className={vista === k ? 'on' : ''} onClick={() => setVista(k)} aria-current={vista === k ? 'page' : undefined}>
              {t} {n != null && <span className="n">{n}</span>}
            </button>
          ))}
        </nav>
        {vista !== 'metricas' && (
          <div className="filtros-pos">
            <select className="inp" value={modalidad} onChange={(e) => setModalidad(e.target.value)} aria-label="Modalidad de atención">
              <option value="">Toda modalidad</option>
              <option value="Ambos">Ambas</option>
              <option value="Online">Online</option>
              <option value="Presencial">Presencial</option>
            </select>
            <input
              className="inp"
              type="search"
              placeholder="Ubicación (barrio, ciudad…)"
              aria-label="Ubicación"
              value={ubicacion}
              onChange={(e) => setUbicacion(e.target.value)}
            />
          </div>
        )}
        <div className="buscar">
          <input
            className="inp"
            type="search"
            placeholder="Buscar por nombre, mail o teléfono"
            aria-label="Buscar por nombre, mail o teléfono"
            autoComplete="off"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setQAbierto(true);
            }}
            onFocus={() => setQAbierto(true)}
            onBlur={() => setTimeout(() => setQAbierto(false), 150)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setQAbierto(false);
                (e.target as HTMLInputElement).blur();
              } else if (e.key === 'Enter' && resultados[0]) elegir(resultados[0]);
            }}
          />
          {qAbierto && norm(q.trim()).length >= 2 && (
            <div className="q-res">
              {resultados.length ? (
                resultados.map((r) => (
                  <button key={`${r.tipo}:${r.id}`} onMouseDown={(e) => e.preventDefault()} onClick={() => elegir(r)}>
                    <span className="nom">
                      {r.n} <span className={`tag ${r.p}`}>{r.p}</span>
                    </span>
                    <span className="sub">{r.txt}</span>
                  </button>
                ))
              ) : (
                <div className="vacia">No hay nadie con ese nombre, mail o teléfono.</div>
              )}
            </div>
          )}
        </div>
      </div>

      {error && <div className="err">No se pudo cargar: {error}</div>}

      {vista === 'revision' && (
        <Bandeja
          posts={postsFiltro}
          cruces={cruces}
          decision={decision}
          consultas={consultas}
          setConsulta={(id, c) =>
            setConsultas((prev) => {
              const m = new Map(prev);
              if (c) m.set(id, c);
              else m.delete(id);
              return m;
            })
          }
          actual={actual}
          setActual={setActual}
          activo={!ficha}
          ctx={ctx}
        />
      )}
      {vista === 'tablero' && (
        <Board procs={procsFiltro} pais={pais} entrevs={entrevs} resps={resps} citas={citas} ctx={ctx} />
      )}
      {vista === 'metricas' && (
        <Metricas
          procs={procsPais}
          movs={movs}
          pais={pais}
          planilla={base.procs.filter((r) => pais === 'T' || r.pais === pais)}
          posts={posts.filter((p) => (p.pais === 'AR' || p.pais === 'UY') && (pais === 'T' || p.pais === pais))}
        />
      )}

      {procFicha && (
        <FichaProceso
          key={procFicha.id}
          x={procFicha}
          pedirMotivo={ficha!.pedirMotivo}
          post={postFicha}
          cruce={postFicha ? cruces.get(postFicha.id) : undefined}
          movs={movs.filter((m) => m.proceso_id === procFicha.id)}
          mails={mails.filter((m) => m.proceso_id === procFicha.id)}
          resps={resps.filter((r) => r.proceso_id === procFicha.id)}
          citas={citas.filter((c) => c.proceso_id === procFicha.id)}
          entrev={entrevs.find((e) => e.proceso_id === procFicha.id) ?? null}
          setEntrev={(e) => setEntrevs((prev) => [...prev.filter((z) => z.proceso_id !== e.proceso_id), e])}
          ctx={ctx}
        />
      )}

      <div className={`rt-toast ${toastTxt ? 'on' : ''} ${toastTxt?.mal ? 'mal' : ''}`} role="status" aria-live="polite">
        {toastTxt?.t}
      </div>
    </div>
  );
}
