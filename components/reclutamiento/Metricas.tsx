'use client';

import { useMemo, useRef, useState } from 'react';
import type { PaisFilter } from '@/lib/types';
import type { Postulacion, ProcesoRow } from '@/lib/reclutamiento';
import { ETAPA, esTraspaso, MOTIVOS, ORDEN, RECRUITERS, type EtapaK, type Mov, type Proc } from './datos';

/**
 * Métricas del tablero. Todo sale de reclu_procesos + reclu_movimientos (el
 * historial que nunca se borra). Los importados de la planilla no entran en
 * los meses: no tienen la fecha de la propuesta, solo la de la carga, y
 * caerían todos en el mes en que se importaron.
 */

/*
 * Los meses de antes del tablero salen de la planilla Proceso y Contratos
 * (tabla `procesos`): una fila por persona que entró al proceso, con
 * recruiter y estado. No tiene la fecha de la propuesta ni de cada etapa: por
 * eso ahí no hay tiempos ni motivos, y "propuestas" son quienes entraron al
 * proceso. La columna Mes es solo el nombre: la planilla es de 2026.
 */
const DESDE = '2026-10';
const PLANILLA_ANIO = 2026;

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const nombreMes = (k: string) => MESES[Number(k.slice(5, 7)) - 1];
const H = 3_600_000;

// Las 4 partes suman las propuestas del mes. Colores en orden fijo.
const PARTES = [
  { k: 'ingr', t: 'Ingresaron', c: 'var(--s1)' },
  { k: 'noin', t: 'Entrevistadas que no ingresan', c: 'var(--s2)' },
  { k: 'proc', t: 'Siguen en proceso', c: 'var(--s3)' },
  { k: 'sinv', t: 'No llegaron a la entrevista', c: 'var(--s0)' },
] as const;
type Parte = (typeof PARTES)[number]['k'];
type Mes = { prop: number; entr: number; ingr: number; noin: number; proc: number; sinv: number };

const DESPUES_ENTREVISTA = new Set<EtapaK>(['entrevista', 'situacional', 'ultimos', 'tyc', 'activar', 'comenzo']);

function mesesDesde(desde: string): string[] {
  const d = new Date();
  const fin = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const out: string[] = [];
  let [y, m] = desde.split('-').map(Number);
  for (let k = `${y}-${String(m).padStart(2, '0')}`; k <= fin; k = `${y}-${String(m).padStart(2, '0')}`) {
    out.push(k);
    if (++m > 12) { m = 1; y++; }
  }
  // Se ven los últimos 6: más no entran en el gráfico.
  return out.slice(-6);
}
const mesPlanilla = (r: ProcesoRow) => {
  const i = MESES.indexOf(String(r.mes ?? '').trim().toLowerCase());
  return i < 0 ? null : `${PLANILLA_ANIO}-${String(i + 1).padStart(2, '0')}`;
};
const mesDe = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

function duracion(ms: number): string {
  if (ms < 48 * H) return `${Math.round(ms / H)} h`;
  return `${Math.round(ms / (24 * H))} días`;
}

export function Metricas({
  procs,
  movs,
  pais,
  planilla,
  posts,
}: {
  procs: Proc[];
  movs: Mov[];
  pais: PaisFilter;
  planilla: ProcesoRow[];
  posts: Postulacion[];
}) {
  const meses = useMemo(() => mesesDesde(DESDE), []);
  const [mes, setMes] = useState(meses[meses.length - 1]);
  const [tip, setTip] = useState<{ m: string; x: number; y: number } | null>(null);
  const chartRef = useRef<HTMLDivElement>(null);

  const movsPor = useMemo(() => {
    const m = new Map<string, Mov[]>();
    for (const x of movs) {
      // Pasar el proceso a la otra recruiter no es un cambio de etapa.
      if (esTraspaso(x)) continue;
      const l = m.get(x.proceso_id) ?? [];
      l.push(x);
      m.set(x.proceso_id, l);
    }
    for (const l of Array.from(m.values())) l.sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
    return m;
  }, [movs]);

  // Cada proceso: en qué mes se mandó la propuesta y hasta dónde llegó.
  const filas = useMemo(
    () =>
      procs
        .filter((x) => !x.importado)
        .map((x) => {
          const ms = movsPor.get(x.id) ?? [];
          const alta = ms.find((m) => m.a_etapa === 'propuesta')?.created_at ?? x.created_at;
          const paso = new Set<string>([x.etapa, ...ms.map((m) => m.a_etapa)]);
          const entr = Array.from(paso).some((e) => DESPUES_ENTREVISTA.has(e as EtapaK)) || DESPUES_ENTREVISTA.has((x.salio_en ?? '') as EtapaK);
          const ingr = paso.has('comenzo') && x.etapa !== 'no_avanza';
          return { x, mes: mesDe(alta), entr, ingr, noav: x.etapa === 'no_avanza' };
        }),
    [procs, movsPor],
  );

  const dePlanilla = useMemo(
    () => planilla.map((r) => ({ r, mes: mesPlanilla(r) })).filter((f): f is { r: ProcesoRow; mes: string } => !!f.mes),
    [planilla],
  );
  const mesesPlanilla = useMemo(() => new Set(dePlanilla.map((f) => f.mes)), [dePlanilla]);
  const postsMes = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of posts) m.set(mesDe(p.postulado_at), (m.get(mesDe(p.postulado_at)) ?? 0) + 1);
    return m;
  }, [posts]);

  const porMes = useMemo(() => {
    const out: Record<string, Mes> = {};
    for (const k of meses) out[k] = { prop: 0, entr: 0, ingr: 0, noin: 0, proc: 0, sinv: 0 };
    // Planilla: todos llegaron a la entrevista (la planilla arranca ahí).
    for (const { r, mes: k } of dePlanilla) {
      const y = out[k];
      if (!y) continue;
      y.prop++;
      y.entr++;
      if (r.estado === 'comienza') y.ingr++;
      else if (r.estado === 'no_avanza') y.noin++;
      else y.proc++;
    }
    for (const f of filas) {
      const y = out[f.mes];
      if (!y) continue;
      y.prop++;
      if (!f.entr) y.sinv++;
      else {
        y.entr++;
        if (f.ingr) y.ingr++;
        else if (f.noav) y.noin++;
        else y.proc++;
      }
    }
    return out;
  }, [filas, meses, dePlanilla]);

  const x = porMes[mes];
  const iAnt = meses.indexOf(mes) - 1;
  const a = iAnt >= 0 ? porMes[meses[iAnt]] : null;
  const p100 = (v: number, t: number) => (t ? (v / t) * 100 : 0);
  const conv = p100(x.ingr, x.prop);
  const quien = pais === 'T' ? 'Argentina y Uruguay' : pais === 'AR' ? 'Argentina' : 'Uruguay';
  const anio = mes.slice(0, 4);

  function delta(act: number, ant: number | null, pp = false) {
    if (ant == null) return <span className="d igual">sin mes anterior para comparar</span>;
    const vs = `vs. ${nombreMes(meses[iAnt])}`;
    if (pp) {
      const d = act - ant;
      const c = Math.abs(d) < 0.05 ? 'igual' : d > 0 ? 'sube' : 'baja';
      return <span className={`d ${c}`}>{d > 0 ? '↑ +' : d < 0 ? '↓ −' : '= '}{Math.abs(d).toFixed(1).replace('.', ',')} pp {vs}</span>;
    }
    if (!ant) return <span className="d igual">{vs}: 0</span>;
    const d = Math.round(((act - ant) / ant) * 100);
    const c = d === 0 ? 'igual' : d > 0 ? 'sube' : 'baja';
    return <span className={`d ${c}`}>{d > 0 ? '↑ +' : d < 0 ? '↓ −' : '= '}{Math.abs(d)}% {vs}</span>;
  }

  // ===== Tiempos: cuánto se queda cada persona en cada etapa =====
  const tiempos = useMemo(() => {
    const en: Partial<Record<EtapaK, number[]>> = {};
    const hastaEntrevista: number[] = [];
    const total: number[] = [];
    for (const f of filas) {
      const ms = movsPor.get(f.x.id) ?? [];
      for (let i = 0; i < ms.length - 1; i++) {
        const k = ms[i].a_etapa as EtapaK;
        (en[k] ??= []).push(Date.parse(ms[i + 1].created_at) - Date.parse(ms[i].created_at));
      }
      const t0 = ms.find((m) => m.a_etapa === 'propuesta');
      const te = ms.find((m) => m.a_etapa === 'entrevista');
      const tc = ms.find((m) => m.a_etapa === 'comenzo');
      if (t0 && te) hastaEntrevista.push(Date.parse(te.created_at) - Date.parse(t0.created_at));
      if (t0 && tc) total.push(Date.parse(tc.created_at) - Date.parse(t0.created_at));
    }
    const prom = (l: number[] | undefined) => (l && l.length ? l.reduce((s, v) => s + v, 0) / l.length : null);
    const max = (l: number[] | undefined) => (l && l.length ? Math.max(...l) : null);
    return { en, hastaEntrevista, total, prom, max };
  }, [filas, movsPor]);

  const resp: [string, string, string, number[] | undefined][] = [
    ['Propuesta', 'Agendar la entrevista', '7 días', tiempos.hastaEntrevista],
    ['Próximo paso', 'Completar el situacional', 'próximo día hábil', tiempos.en.situacional],
    ['Últimos pasos', 'Los 2 formularios de perfil', '24 h', tiempos.en.ultimos],
  ];
  const respProm = resp.map((r) => tiempos.prom(r[3])).filter((v): v is number => v != null);
  const maxResp = Math.max(24 * H, ...respProm);

  // ===== Equipo y motivos (del mes elegido) =====
  const delMes = filas.filter((f) => f.mes === mes);
  const planMes = dePlanilla.filter((f) => f.mes === mes).map((f) => f.r);
  const recs = RECRUITERS.map(
    (r) =>
      [
        r,
        delMes.filter((f) => f.x.recruiter === r).length + planMes.filter((p) => p.recruiter === r).length,
        delMes.filter((f) => f.x.recruiter === r && f.ingr).length + planMes.filter((p) => p.recruiter === r && p.estado === 'comienza').length,
      ] as const,
  );
  const esPlanilla = mesesPlanilla.has(mes);
  const nPosts = postsMes.get(mes) ?? 0;
  const nPostsAnt = iAnt >= 0 ? postsMes.get(meses[iAnt]) ?? 0 : null;
  const maxR = Math.max(1, ...recs.map((r) => r[1]));
  // No avanza del mes = el día en que salió, no el de la propuesta.
  const noavMes = procs.filter((p) => p.etapa === 'no_avanza' && p.etapa_desde && mesDe(p.etapa_desde) === mes);
  const mot = MOTIVOS.map((m) => [m, noavMes.filter((p) => p.motivo_no_avanza === m).length] as const)
    .filter(([, n]) => n > 0)
    .sort((p, q) => q[1] - p[1]);
  const totM = noavMes.length;

  // ===== Gráfico de barras apiladas =====
  const W = 560, HH = 250, top = 22, base = 210;
  const bw = Math.min(92, ((W - 40) / meses.length) * 0.62);
  const tots = meses.map((m) => porMes[m].prop);
  const paso = Math.ceil(Math.max(...tots, 1) / 4 / 10) * 10 || 10;
  const techo = paso * 4;
  const esc = (v: number) => (v / techo) * (base - top);
  const valor = (y: Mes, k: Parte) => y[k];

  return (
    <>
      <div className="met-top">
        <div className="seg" role="group" aria-label="Mes">
          {meses.map((m) => (
            <button key={m} className={m === mes ? 'on' : ''} onClick={() => setMes(m)}>
              {cap(nombreMes(m).slice(0, 3))}
            </button>
          ))}
        </div>
        <span className="sub">
          {quien} · {cap(nombreMes(mes))} {anio}
          {x.proc + x.sinv > 0 ? ' · todavía hay procesos abiertos' : ''}
        </span>
      </div>
      {esPlanilla && (
        <div className="sub" style={{ marginTop: 4 }}>
          Fuente: planilla Proceso y Contratos. Cuenta a quienes entraron al proceso ese mes; la planilla no tiene tiempos ni motivos de No avanza (eso sale del tablero, desde diciembre).
        </div>
      )}

      <div className="mx-sec">Volumen</div>
      <div className="mx-kpis">
        {(
          [
            ['Postulaciones (form)', nPosts, delta(nPosts, nPostsAnt)],
            [esPlanilla ? 'Entraron al proceso' : 'Propuestas enviadas', x.prop, delta(x.prop, a?.prop ?? null)],
            ['Entrevistadas', x.entr, delta(x.entr, a?.entr ?? null)],
            ['Ingresaron', x.ingr, delta(x.ingr, a?.ingr ?? null)],
            ['Conversión (propuesta → ingreso)', `${conv.toFixed(1).replace('.', ',')}%`, delta(conv, a ? p100(a.ingr, a.prop) : null, true)],
          ] as [string, string | number, React.ReactNode][]
        ).map(([t, v, d], i) => (
          <div key={t} className={`mx-kpi ${i === 3 ? 'on' : ''}`}>
            <div className="t">{t}</div>
            <div className="v">{v}</div>
            {d}
          </div>
        ))}
      </div>

      <div className="mx-sec">Qué pasó con cada propuesta, mes a mes</div>
      <div className="mx-fila">
        <div>
          <div
            className="mx-chart"
            ref={chartRef}
            onMouseLeave={() => setTip(null)}
          >
            {tip && (
              <div className="mx-tip" style={{ left: tip.x, top: tip.y }}>
                <b>{cap(nombreMes(tip.m))}</b> · {porMes[tip.m].prop} propuestas
                {PARTES.map((pt) => (
                  <div key={pt.k}>
                    <span><i style={{ background: pt.c }} />{pt.t}</span>
                    <span className="mono">{valor(porMes[tip.m], pt.k)}</span>
                  </div>
                ))}
              </div>
            )}
            <svg viewBox={`0 0 ${W} ${HH}`} role="img" aria-label="Propuestas por mes y qué pasó con cada una">
              {[0, 1, 2, 3, 4].map((g) => {
                const yv = base - esc(g * paso);
                return (
                  <g key={g}>
                    <line className="grid" x1={40} x2={W} y1={yv} y2={yv} />
                    <text className="eje" x={32} y={yv + 4} textAnchor="end">{g * paso}</text>
                  </g>
                );
              })}
              {meses.map((m, i) => {
                const y = porMes[m];
                const cx = 40 + ((W - 40) / meses.length) * (i + 0.5);
                const x0 = cx - bw / 2;
                let yy = base;
                const vis = PARTES.map((pt) => [pt, valor(y, pt.k)] as const).filter(([, v]) => v > 0);
                const segs = vis.map(([pt, v], k) => {
                  const h = esc(v);
                  const ult = k === vis.length - 1;
                  const hh = Math.max(h - (ult ? 0 : 2), 0.5);
                  const el = ult ? (
                    <path key={pt.k} className="seg-b" fill={pt.c} d={`M${x0},${yy} v${-(hh - 4)} q0,-4 4,-4 h${bw - 8} q4,0 4,4 v${hh - 4} z`} />
                  ) : (
                    <rect key={pt.k} className="seg-b" fill={pt.c} x={x0} y={yy - hh} width={bw} height={hh} />
                  );
                  yy -= h;
                  return el;
                });
                return (
                  <g
                    key={m}
                    className={`barra-mes ${m === mes ? 'on' : ''}`}
                    tabIndex={0}
                    role="button"
                    aria-label={`${cap(nombreMes(m))}: ${y.prop} propuestas`}
                    onClick={() => setMes(m)}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setMes(m)}
                    onMouseMove={(e) => {
                      const box = chartRef.current?.getBoundingClientRect();
                      if (!box) return;
                      setTip({ m, x: Math.max(0, Math.min(e.clientX - box.left + 14, box.width - 200)), y: Math.max(0, e.clientY - box.top - 20) });
                    }}
                  >
                    <rect x={x0 - 14} y={top - 18} width={bw + 28} height={base - top + 40} fill="transparent" />
                    {segs}
                    <text className="tot" x={cx} y={yy - 7} textAnchor="middle">{y.prop}</text>
                    <text className="eje" x={cx} y={base + 18} textAnchor="middle">
                      {nombreMes(m).slice(0, 3)}
                      {i === meses.length - 1 && y.proc + y.sinv ? ' ·' : ''}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
          <div className="mx-ley">
            {PARTES.map((pt) => (
              <span key={pt.k}><i style={{ background: pt.c }} />{pt.t}</span>
            ))}
          </div>
        </div>
        <div className="mx-panel">
          <div className="h">{cap(nombreMes(mes))} {anio}{x.proc + x.sinv > 0 ? ' · en curso' : ''}</div>
          <div className="big">{x.prop} <span className="sub" style={{ fontSize: 13 }}>propuestas</span></div>
          {PARTES.map((pt) => {
            const v = valor(x, pt.k);
            const q = p100(v, x.prop);
            return (
              <div key={pt.k} className="mx-item">
                <div className="r">
                  <span><i style={{ background: pt.c }} />{pt.t}</span>
                  <span className="n">{v}<span>{Math.round(q)}%</span></span>
                </div>
                <div className="mx-track"><b style={{ width: `${q}%`, background: pt.c }} /></div>
              </div>
            );
          })}
          <div className="sub">
            De las {x.entr} entrevistadas ingresaron {x.ingr} ({x.entr ? Math.round(p100(x.ingr, x.entr)) : 0}%).
            {x.sinv > 0 && ' "No llegaron a la entrevista" incluye a quienes todavía no agendaron.'}
          </div>
        </div>
      </div>

      <div className="mx-sec">Tiempos</div>
      <div className="mx-grid2">
        <div className="mx-panel">
          <div className="h">Cuánto tardan en responder cada mail</div>
          <div className="big">
            {respProm.length ? `≈ ${duracion(respProm.reduce((s, v) => s + v, 0) / respProm.length)}` : '—'}{' '}
            <span className="sub" style={{ fontSize: 13 }}>en promedio</span>
          </div>
          {resp.map(([m, q, pl, l]) => {
            const p = tiempos.prom(l);
            const mx = tiempos.max(l);
            return (
              <div key={m} className="mx-item">
                <div className="r">
                  <span>{m}</span>
                  <span className="n">{p != null ? duracion(p) : '—'}</span>
                </div>
                <div className="mx-track"><b style={{ width: `${p != null ? Math.min(100, (p / maxResp) * 100) : 0}%`, background: 'var(--s1)' }} /></div>
                <div className="sub">
                  {q} · plazo {pl}
                  {mx != null ? ` · el más lento: ${duracion(mx)}` : ' · todavía sin datos'}
                </div>
              </div>
            );
          })}
          <div className="sub">Todos los meses, desde que se usa el tablero.</div>
        </div>
        <div className="mx-panel">
          <div className="h">De la propuesta al ingreso</div>
          <div className="big">
            {tiempos.prom(tiempos.total) != null ? Math.round(tiempos.prom(tiempos.total)! / (24 * H)) : '—'}{' '}
            <span className="sub" style={{ fontSize: 13 }}>días en promedio</span>
          </div>
          {(ORDEN.filter((k) => k !== 'comenzo' && k !== 'no_avanza' && !(k === 'agenda' && pais === 'AR')) as EtapaK[]).map((k) => {
            const p = tiempos.prom(tiempos.en[k]);
            return (
              <div key={k} className="mx-item">
                <div className="r">
                  <span>{ETAPA[k].t}</span>
                  <span className="n">
                    {p != null ? duracion(p) : '—'}
                    {ETAPA[k].limT && <span>plazo {ETAPA[k].limT}</span>}
                  </span>
                </div>
              </div>
            );
          })}
          {!tiempos.total.length && <div className="sub">Aparece cuando alguien llegue a Comenzó desde el tablero.</div>}
        </div>
      </div>

      <div className="mx-sec">Equipo y motivos</div>
      <div className="mx-grid2">
        <div className="mx-panel">
          <div className="h">Por recruiter · {nombreMes(mes)}</div>
          <div className="big">{delMes.length} <span className="sub" style={{ fontSize: 13 }}>propuestas</span></div>
          {recs.map(([r, n, c]) => (
            <div key={r} className="mx-item">
              <div className="r">
                <span>{r}</span>
                <span className="n">{n}<span>{c} ingresaron</span></span>
              </div>
              <div className="mx-track"><b style={{ width: `${(n / maxR) * 100}%`, background: 'var(--s1)' }} /></div>
            </div>
          ))}
        </div>
        <div className="mx-panel">
          <div className="h">Motivos de No avanza · {nombreMes(mes)}</div>
          <div className="big">{totM} <span className="sub" style={{ fontSize: 13 }}>no avanzan</span></div>
          {mot.length === 0 && (
            <div className="sub">{esPlanilla ? 'La planilla no tiene los motivos de No avanza.' : 'Nadie salió del proceso este mes.'}</div>
          )}
          {mot.map(([t, n]) => (
            <div key={t} className="mx-item">
              <div className="r">
                <span>{t}</span>
                <span className="n">{n}<span>{Math.round((n / totM) * 100)}%</span></span>
              </div>
              <div className="mx-track"><b style={{ width: `${(n / totM) * 100}%`, background: 'var(--s2)' }} /></div>
            </div>
          ))}
          <div className="sub">De quienes entraron al proceso. Los No avanza de &quot;Para revisar&quot; no cuentan acá.</div>
        </div>
      </div>
    </>
  );
}
