'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Cruce, DecisionRow, Postulacion } from '@/lib/reclutamiento';
import { BloquePostulacion } from './BloquePostulacion';
import {
  CASILLA,
  MOTIVOS,
  RECRUITERS,
  avanzarPostulacion,
  fecha,
  noAvanzaPostulacion,
  pasarConsulta,
  propuesta,
  quitarConsulta,
  resultado,
  type ConsultaRow,
  type Proc,
} from './datos';
import type { Ctx } from './Tablero';

type Filtro = 'todas' | 'g' | 'r' | 'con' | 'res';
type Periodo = '30' | '90' | 'T';

/**
 * "Para revisar": postulaciones sin decisión. Al arrancar el tablero ninguna
 * de las ~1700 históricas tiene decisión (las decidía Talent en la planilla),
 * así que por defecto se ven las de los últimos 30 días: lo de antes ya pasó
 * por la planilla Proceso y Contratos. El selector deja ir más atrás.
 */
export function Bandeja({
  posts,
  cruces,
  decision,
  consultas,
  setConsulta,
  actual,
  setActual,
  activo,
  ctx,
}: {
  posts: Postulacion[];
  cruces: Map<string, Cruce>;
  decision: (id: string) => DecisionRow | null;
  consultas: Map<string, ConsultaRow>;
  setConsulta: (postulacionId: string, c: ConsultaRow | null) => void;
  actual: string | null;
  setActual: (id: string | null) => void;
  activo: boolean;
  ctx: Ctx;
}) {
  const [filtro, setFiltro] = useState<Filtro>('todas');
  const [periodo, setPeriodo] = useState<Periodo>('30');
  const [motivo, setMotivo] = useState('');
  const [comentario, setComentario] = useState('');
  const [guardando, setGuardando] = useState(false);
  // Las decididas en esta sesión quedan en la lista, apagadas, como en la
  // maqueta: así se ve qué se hizo y se puede volver con K.
  const [hechas, setHechas] = useState<Set<string>>(new Set());
  const motivoRef = useRef<HTMLSelectElement>(null);

  const desde = periodo === 'T' ? 0 : Date.now() - Number(periodo) * 86_400_000;
  const enPeriodo = useMemo(() => posts.filter((p) => Date.parse(p.postulado_at) >= desde), [posts, desde]);
  // Sin decisión en la Matrix pero con resultado conocido (entró, se fue, o
  // ya pasó por la planilla): no son para revisar. Ver `resultado`.
  const resultados = useMemo(() => {
    const m = new Map<string, NonNullable<ReturnType<typeof resultado>>>();
    for (const p of enPeriodo) {
      const c = cruces.get(p.id);
      const r = c && !decision(p.id) ? resultado(p, c) : null;
      if (r) m.set(p.id, r);
    }
    return m;
  }, [enPeriodo, cruces, decision]);
  // "Que la mire Belu / Orne": mientras no se decida sale de Para revisar y va
  // a Consultas. Sin filtro de período: una consulta vieja no se tiene que perder.
  const consulta = (id: string) => (!decision(id) ? consultas.get(id) ?? null : null);
  const enConsulta = useMemo(
    () => posts.filter((p) => !decision(p.id) && consultas.has(p.id) && !(cruces.get(p.id) && resultado(p, cruces.get(p.id)!))),
    [posts, decision, consultas, cruces],
  );
  const pendientes = useMemo(
    () => enPeriodo.filter((p) => !decision(p.id) && !resultados.has(p.id) && !consultas.has(p.id)),
    [enPeriodo, decision, resultados, consultas],
  );
  const prop = useMemo(() => {
    const m = new Map<string, ReturnType<typeof propuesta>>();
    for (const p of enPeriodo) {
      const c = cruces.get(p.id);
      if (c) m.set(p.id, propuesta(p, c));
    }
    return m;
  }, [enPeriodo, cruces]);

  const cola = useMemo(
    () =>
      filtro === 'res'
        ? enPeriodo.filter((p) => resultados.has(p.id))
        : filtro === 'con'
          ? [...enConsulta, ...posts.filter((p) => hechas.has(p.id) && !enConsulta.includes(p) && consultas.has(p.id))]
          : enPeriodo.filter(
              (p) =>
                ((!decision(p.id) && !resultados.has(p.id) && !consultas.has(p.id)) || hechas.has(p.id)) &&
                (filtro === 'todas' || prop.get(p.id)?.k === filtro),
            ),
    [enPeriodo, posts, decision, hechas, filtro, prop, resultados, consultas, enConsulta],
  );
  // En Consultas, las consultadas son las que faltan; en las demás, las que no tienen consulta.
  const sinDecidir = (id: string) => !decision(id) && !resultados.has(id) && (filtro === 'con') === consultas.has(id);

  function siguiente(dir: 1 | -1, desdeId = actual) {
    const l = cola.filter((p) => sinDecidir(p.id) || p.id === desdeId);
    const sig = l.filter((p) => sinDecidir(p.id) && p.id !== desdeId);
    if (!sig.length) return setActual(null);
    const i = l.findIndex((p) => p.id === desdeId);
    if (i < 0) return setActual(sig[0].id);
    for (let k = 1; k <= l.length; k++) {
      const p = l[(i + dir * k + l.length * 2) % l.length];
      if (sinDecidir(p.id) && p.id !== desdeId) return setActual(p.id);
    }
  }

  // Al entrar (o cambiar el filtro) se abre la primera pendiente.
  // Sin postulaciones todavía (cargando) no se toca: si no, se pierde la que
  // venía en la dirección de la página al recargar.
  useEffect(() => {
    if (!posts.length) return;
    if (!actual || !posts.some((p) => p.id === actual)) {
      const primera = cola.find((p) => sinDecidir(p.id));
      setActual(primera?.id ?? null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtro, periodo, posts.length]);

  useEffect(() => {
    setMotivo('');
    setComentario('');
  }, [actual]);

  const p = posts.find((x) => x.id === actual) ?? null;
  const c = p ? cruces.get(p.id) : undefined;
  const d = p ? decision(p.id) : null;
  // Directo del cruce, no de `resultados`: desde el buscador se puede abrir
  // una postulación fuera del período elegido (pasó: se veía "Propone:
  // avanza" en alguien que ya había entrado y se había ido).
  const res = p && c && !d ? resultado(p, c) : null;

  const cons = p ? consulta(p.id) : null;

  async function consultar(para: string) {
    if (!p || d || res || guardando) return;
    if (!ctx.userEmail) return ctx.toast('No se sabe quién está usando el dashboard: volvé a entrar.', true);
    setGuardando(true);
    const id = p.id;
    try {
      setConsulta(id, await pasarConsulta(id, para, comentario, ctx.userEmail));
      ctx.toast(`${p.nombre}: queda en Consultas para que la mire ${para}.`);
      siguiente(1, id);
    } catch (e) {
      ctx.fallo(e);
    } finally {
      setGuardando(false);
    }
  }

  async function sacarConsulta() {
    if (!p || guardando) return;
    setGuardando(true);
    try {
      await quitarConsulta(p.id);
      setConsulta(p.id, null);
      ctx.toast(`${p.nombre}: vuelve a Para revisar.`);
    } catch (e) {
      ctx.fallo(e);
    } finally {
      setGuardando(false);
    }
  }

  async function decidir(dec: 'avanza' | 'no_avanza', rec?: string) {
    if (!p || !c || d || res || guardando) return;
    if (!ctx.userEmail) return ctx.toast('No se sabe quién está usando el dashboard: volvé a entrar.', true);
    if (dec === 'no_avanza' && !motivo) {
      ctx.toast('Elegí el motivo de No avanza.');
      motivoRef.current?.focus();
      return;
    }
    // Si lo desvinculamos nosotros, que avance tiene que ser a conciencia.
    if (dec === 'avanza' && c.historial === 'baja_nuestra' && !window.confirm(`${p.nombre}: la desvinculamos nosotros. ¿Avanza igual?`)) return;
    setGuardando(true);
    const id = p.id;
    try {
      if (dec === 'avanza' && rec) {
        const { proc, decision: dr } = await avanzarPostulacion(p, rec, comentario, ctx.userEmail);
        ctx.agregarDecision(dr as DecisionRow);
        ctx.agregarProc(proc as Proc);
        ctx.toast(
          p.pais === 'UY'
            ? `Propuesta anotada para salir desde ${CASILLA.UY} pidiendo el comprobante DGI. Cuando lo mande, sale la agenda de ${rec}.`
            : `Propuesta anotada para salir desde ${CASILLA.AR} con la agenda de ${rec}. Pasa a "Propuesta enviada".`,
        );
      } else {
        const dr = await noAvanzaPostulacion(p, motivo, comentario, ctx.userEmail);
        ctx.agregarDecision(dr as DecisionRow);
        ctx.toast(`${p.nombre}: no avanza (${motivo}).`);
      }
      setHechas((s) => new Set(s).add(id));
      siguiente(1, id);
    } catch (e) {
      ctx.fallo(e);
    } finally {
      setGuardando(false);
    }
  }

  // Atajos: O / B / N, J / K. Solo con la bandeja a la vista, sin ficha
  // abierta y fuera de los campos de texto (si no, escribir "no" decide).
  useEffect(() => {
    if (!activo) return;
    const h = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (document.activeElement as HTMLElement | null)?.tagName ?? '';
      if (/TEXTAREA|INPUT|SELECT/.test(tag)) return;
      const k = e.key.toLowerCase();
      if (k === 'o') decidir('avanza', 'Orne');
      else if (k === 'b') decidir('avanza', 'Belu');
      else if (k === 'n') decidir('no_avanza');
      else if (k === 'j') siguiente(1);
      else if (k === 'k') siguiente(-1);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  const n = (k: 'g' | 'r') => pendientes.filter((x) => prop.get(x.id)?.k === k).length;
  const tiles: [Filtro, string, number, string][] = [
    ['todas', 'Para revisar', pendientes.length, ''],
    ['g', 'Propone avanzar', n('g'), 'g'],
    ['r', 'Propone no avanzar', n('r'), 'r'],
    ['con', 'Consultas', enConsulta.length, 'y'],
    ['res', 'Ya resueltas', resultados.size, 'b'],
  ];
  const libres = cola.filter((x) => sinDecidir(x.id));
  const pos = p ? libres.findIndex((x) => x.id === p.id) : -1;
  const pr = p ? prop.get(p.id) ?? (c ? propuesta(p, c) : null) : null;
  // Ámbar para "Para mirar" (spec, Colores): avanza pero hay algo que revisar.
  const colorPr = pr ? (pr.k === 'g' && pr.mirar.length ? 'y' : pr.k) : 'g';

  return (
    <>
      <div className="tiles" role="group" aria-label="Qué propone la Matrix">
        {tiles.map(([k, t, cant, cl]) => (
          <button key={k} className={`tile ${cl} ${filtro === k ? 'on' : ''}`} aria-pressed={filtro === k} onClick={() => { setFiltro(k); setActual(null); }}>
            <span className="kv">{cant}</span>
            <span className="kl">
              {cl && <span className={`dot ${cl}`} />}
              {t}
            </span>
          </button>
        ))}
      </div>
      <div className="bandeja">
        <aside className="cola" aria-label="Postulaciones para revisar">
          <div className="cola-top">
            <span className="lbl">{filtro === 'todas' ? 'Llegaron del form de Requisitos' : tiles.find((x) => x[0] === filtro)![1]}</span>
            <select value={periodo} onChange={(e) => { setPeriodo(e.target.value as Periodo); setActual(null); }} aria-label="Desde cuándo">
              <option value="30">Últimos 30 días</option>
              <option value="90">Últimos 90 días</option>
              <option value="T">Desde siempre</option>
            </select>
          </div>
          <ul>
            {cola.length === 0 && <li className="vacia">No hay postulaciones con este filtro.</li>}
            {cola.slice(0, 400).map((x) => {
              const xc = cruces.get(x.id);
              const xp = prop.get(x.id);
              const xd = decision(x.id);
              const xr = resultados.get(x.id);
              const xcon = consulta(x.id);
              const pill: ['r' | 'y' | 'g', string] | null = xr
                ? [xr.k, xr.t]
                : xcon
                  ? ['y', `⚑ Para ${xcon.para}`]
                  : xc
                    ? pillHist(xc)
                    : null;
              const dotK = xp ? (xp.k === 'g' && xp.mirar.length ? 'y' : xp.k) : 'g';
              return (
                <li key={x.id} className={xd ? 'hecha' : ''}>
                  <button className={actual === x.id ? 'on' : ''} onClick={() => setActual(x.id)}>
                    <span className={`dot ${dotK}`} title={xp?.t} />
                    <span style={{ minWidth: 0 }}>
                      <div className="nom">{x.nombre}</div>
                      <div className="sub">
                        <span className={`tag ${x.pais}`}>{x.pais}</span> · {fecha(x.postulado_at)}
                        {xd && ` · ${xd.decision === 'avanza' ? xd.motivo : `No avanza · ${xd.motivo}`}`}
                      </div>
                    </span>
                    {pill && (
                      <span className={`pill ${pill[0]}`} style={{ padding: '1px 6px' }}>
                        {pill[1]}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
            {cola.length > 400 && <li className="vacia">Se muestran las 400 más nuevas. Usá el buscador para las demás.</li>}
          </ul>
        </aside>

        <article className="ficha">
          {!p || !pr ? (
            <div className="vacia" style={{ padding: '40px 18px' }}>
              {filtro === 'con' && !libres.length
                ? 'No hay consultas pendientes. Desde Para revisar, "Que la mire…" pasa una postulación acá.'
                : filtro === 'res'
                ? 'Postulaciones que ya tienen resultado: entraron a la plataforma o ya pasaron por la planilla Proceso y Contratos. Elegí una para ver dónde quedó.'
                : libres.length
                  ? 'Elegí una postulación de la lista.'
                  : 'Listo: no quedan postulaciones por revisar con este filtro.'}
            </div>
          ) : (
            <>
              <div className="f-head">
                <div>
                  <h2>{p.nombre}</h2>
                  <div className="meta">
                    <span className={`tag ${p.pais}`}>{p.pais === 'AR' ? 'Argentina' : 'Uruguay'}</span>
                    <span className="sub">se postuló el {fecha(p.postulado_at)}</span>
                    <span className="sub mono">{p.email}</span>
                    {p.zona && <span className="sub">📍 {p.zona}</span>}
                  </div>
                </div>
                <div className="pos sub">
                  {res ? (
                    <span className={`pill ${res.k}`}>{res.t}</span>
                  ) : d ? (
                    <span className="pill b">Decidido: {d.decision === 'avanza' ? d.motivo : `No avanza · ${d.motivo}`}</span>
                  ) : pos >= 0 ? (
                    <>
                      <span className="mono">{pos + 1} de {libres.length}</span> por revisar
                    </>
                  ) : null}
                </div>
              </div>
              {res ? (
                <div className="propone b">
                  <span className="dot b" />
                  <div>
                    <b>Ya tiene resultado: {res.t}</b>
                    <ul>
                      <li>No hace falta decidir: esta postulación ya se resolvió fuera del tablero. Abajo está el detalle del cruce.</li>
                    </ul>
                  </div>
                </div>
              ) : (
              <>
              {cons && (
                <div className="propone y">
                  <span className="dot y" />
                  <div>
                    <b>
                      ⚑ {quien(cons.pedido_por)} pidió que la mire {cons.para} · {fecha(cons.created_at)}
                    </b>
                    <ul>
                      {cons.nota && <li>“{cons.nota}”</li>}
                      <li>
                        Decidí abajo como siempre.{' '}
                        <button className="lnk" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', textDecoration: 'underline', color: 'inherit', font: 'inherit' }} disabled={guardando} onClick={sacarConsulta}>
                          Sacar de Consultas
                        </button>
                      </li>
                    </ul>
                  </div>
                </div>
              )}
              <div className={`propone ${colorPr}`}>
                <span className={`dot ${colorPr}`} />
                <div>
                  <b>{pr.t}</b>
                  <ul>
                    {pr.razones.map((r) => <li key={r}>{r}</li>)}
                    {pr.mirar.map((r) => (
                      <li key={r} style={{ color: 'var(--am)' }}>⚠ Para mirar: {r}</li>
                    ))}
                  </ul>
                </div>
              </div>
              </>
              )}
              <div style={{ padding: '14px 18px 4px' }}>
                <BloquePostulacion p={p} c={c} />
              </div>
              {!d && !res && (
                <div className="decidir">
                  <span className="lbl">Avanza: mandar la propuesta con la agenda de</span>
                  <div className="recs">
                    {RECRUITERS.map((r) => (
                      <button key={r} className="btn d-av" disabled={guardando} onClick={() => decidir('avanza', r)}>
                        {r} <kbd>{r[0]}</kbd>
                      </button>
                    ))}
                    <span className="nota-mail">
                      {p.pais === 'UY'
                        ? `Sale desde ${CASILLA.UY} pidiendo el comprobante DGI. El link de agenda de quien elijas sale cuando lo adjunta.`
                        : `Sale desde ${CASILLA.AR} con el link de agenda de quien elijas.`}{' '}
                      Queda como su recruiter.
                    </span>
                  </div>
                  <span className="lbl" style={{ marginTop: 6 }}>O bien</span>
                  <div className="fila">
                    <select ref={motivoRef} className="inp" value={motivo} onChange={(e) => setMotivo(e.target.value)} aria-label="Motivo de No avanza">
                      <option value="">Motivo de No avanza…</option>
                      {MOTIVOS.map((m) => <option key={m}>{m}</option>)}
                    </select>
                    <button className="btn d-no" disabled={guardando} onClick={() => decidir('no_avanza')}>
                      No avanza <kbd>N</kbd>
                    </button>
                    <span className="atajos">
                      Al decidir pasa sola a la siguiente · <kbd>J</kbd> <kbd>K</kbd> para moverse
                    </span>
                  </div>
                  <input
                    className="inp"
                    value={comentario}
                    onChange={(e) => setComentario(e.target.value)}
                    placeholder="Comentario (opcional). Queda para si se vuelve a postular, o como nota de la consulta."
                    aria-label="Comentario"
                  />
                  {/* Pedido de Orne: cuando un perfil les da duda, se lo pasan a la otra (de cualquier país). */}
                  <div className="fila">
                    <span className="lbl">¿Te genera duda?</span>
                    {RECRUITERS.filter((r) => r !== cons?.para).map((r) => (
                      <button key={r} className="btn" disabled={guardando} onClick={() => consultar(r)}>
                        Que la mire {r}
                      </button>
                    ))}
                    <span className="atajos">Pasa a Consultas con el comentario como nota</span>
                  </div>
                </div>
              )}
            </>
          )}
        </article>
      </div>
    </>
  );
}

/** "orne@…" → "orne": quién pidió la consulta, corto. */
function quien(email: string): string {
  const u = email.split('@')[0];
  return u.charAt(0).toUpperCase() + u.slice(1);
}

function pillHist(c: Cruce): ['r' | 'y', string] | null {
  if (c.entroDespues) return null;
  if (c.historial === 'baja_nuestra') return ['r', 'La desvinculamos'];
  if (c.historial === 'activo') return ['y', 'Ya atiende'];
  if (c.historial === 'baja_propia' || c.historial === 'baja') return ['y', 'Ya estuvo'];
  if (c.historial === 'posible') return ['y', '¿Ya estuvo? (nombre)'];
  if (c.previas.length) return ['y', 'Se postuló antes'];
  return null;
}
