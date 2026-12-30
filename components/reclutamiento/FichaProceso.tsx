'use client';

import { useEffect, useRef, useState } from 'react';
import type { Cruce, Postulacion } from '@/lib/reclutamiento';
import { avanzar, guardarCampos, llegoComprobante, moverAMano, noAvanza, perfilActivado, tildar } from './acciones';
import { BloquePostulacion, useRespuestas } from './BloquePostulacion';
import {
  CASILLA,
  ETAPA,
  ETAPAS,
  MOTIVOS,
  PREG,
  CONFIRMA,
  REQS,
  TEXTO_MAIL,
  dias,
  esLink,
  esTraspaso,
  cancelarMail,
  faltaDgi,
  fecha,
  mailNoAvanza,
  guardarEntrevista,
  recruiterEn,
  sugerida,
  textoFirma,
  type EtapaK,
  type Entrev,
  type MailRow,
  type Mov,
  type Proc,
  type RespRow,
  type CitaRow,
} from './datos';
import type { Ctx } from './Tablero';
import { AvisoRespuesta, ListaRespuestas } from './Respuestas';
import { AvisoCancelacion, HistorialCitas, Reprog } from './Citas';
import { AvisoInvitada, BotonPasar } from './Traspaso';

const VACIA = (id: string): Entrev => ({
  proceso_id: id,
  requisitos: Array(REQS.length + CONFIRMA.length).fill(null),
  preguntas: Array(10).fill(null),
  observaciones: Array(10 + CONFIRMA.length).fill(''),
  decision_final: null,
  actualizado_por: null,
  updated_at: '',
});
const TXT_DEC = { avanza: 'Avanza', en_duda: 'En duda', no_avanza: 'No avanza' } as const;
const TXT_Q = ['Bien', 'A revisar', 'Mal'];

export function FichaProceso({
  x,
  pedirMotivo: pedirInicial,
  post,
  cruce,
  movs,
  mails,
  resps,
  citas,
  entrev,
  setEntrev,
  ctx,
}: {
  x: Proc;
  pedirMotivo: boolean;
  post: Postulacion | null;
  cruce: Cruce | undefined;
  movs: Mov[];
  mails: MailRow[];
  resps: RespRow[];
  citas: CitaRow[];
  entrev: Entrev | null;
  setEntrev: (e: Entrev) => void;
  ctx: Ctx;
}) {
  const [pedirMotivo, setPedirMotivo] = useState(pedirInicial);
  const [motivo, setMotivo] = useState('');
  // Para el caso raro en que el mail que corresponde al motivo no conviene.
  const [sinMail, setSinMail] = useState(false);
  // Vino por "Cambiar etapa → No avanza": falta el motivo y confirmar. Belu lo
  // dio por hecho porque la lista volvía a su lugar y nada decía qué faltaba.
  const [porCambio, setPorCambio] = useState(false);
  const [ev, setEv] = useState<Entrev>(() => normalizarEv(entrev, x.id));
  const [estadoGuardado, setEstadoGuardado] = useState<'' | 'guardando' | 'ok' | 'error'>('');
  const [verEval, setVerEval] = useState(false);
  const [dgiLink, setDgiLink] = useState('');
  const respForm = useRespuestas(x.postulacion_id);
  const cerrarRef = useRef<HTMLButtonElement>(null);
  const motivoRef = useRef<HTMLSelectElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const pendiente = useRef<Entrev | null>(null);
  const et = ETAPA[x.etapa];
  const d = dias(x.etapa_desde);

  useEffect(() => {
    (pedirMotivo ? motivoRef.current : cerrarRef.current)?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && ctx.cerrarFicha();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [ctx]);

  // Si se cierra la ficha con un cambio sin guardar, se guarda igual.
  useEffect(
    () => () => {
      if (pendiente.current) {
        clearTimeout(timer.current);
        guardarEntrevista(sinFecha(pendiente.current)).catch(() => {});
      }
    },
    [],
  );

  // La evaluación se guarda sola (spec): cada cambio espera 800 ms sin otro
  // antes de escribir, así marcar varias preguntas seguidas es una escritura.
  function cambiarEv(nuevo: Entrev, inmediato = false) {
    if (!ctx.userEmail) return ctx.toast('No se sabe quién está usando el dashboard: volvé a entrar.', true);
    const e = { ...nuevo, actualizado_por: ctx.userEmail };
    setEv(e);
    pendiente.current = e;
    setEstadoGuardado('guardando');
    clearTimeout(timer.current);
    const guardar = async () => {
      pendiente.current = null;
      try {
        await guardarEntrevista(sinFecha(e));
        setEntrev({ ...e, updated_at: new Date().toISOString() });
        setEstadoGuardado('ok');
      } catch (err) {
        setEstadoGuardado('error');
        ctx.toast(`No se guardó la evaluación: ${err instanceof Error ? err.message : ''}`, true);
      }
    };
    if (inmediato) return guardar();
    timer.current = setTimeout(guardar, 800);
  }

  async function decisionFinal(v: '' | 'avanza' | 'en_duda' | 'no_avanza') {
    if (v === 'avanza' && faltaDgi(x)) {
      ctx.toast('Falta el comprobante DGI de la unipersonal.');
      return;
    }
    await cambiarEv({ ...ev, decision_final: v || null }, true);
    if (v === 'avanza') avanzar(x, ctx);
    else if (v === 'no_avanza') {
      setPedirMotivo(true);
      setMotivo('No pasó la entrevista');
      setTimeout(() => motivoRef.current?.focus(), 0);
    } else if (v === 'en_duda') ctx.toast(`${x.nombre}: queda en Entrevista marcada "En duda". No sale ningún mail.`);
  }

  const s = sugerida(ev);
  const cuenta = [0, 1, 2].map((v) => ev.preguntas.filter((z) => z === v).length);
  const evHecha = entrev && entrev.preguntas.some((z) => z != null);
  const yaEntrevistada =
    ['situacional', 'ultimos', 'tyc', 'activar', 'comenzo'].includes(x.etapa) ||
    (x.etapa === 'no_avanza' && ['entrevista', 'situacional', 'ultimos', 'tyc', 'activar'].includes(x.salio_en ?? ''));

  // Todo lo que la persona mandó, en una fila: grabación y las respuestas a los
  // formularios (cada link abre su fila en la planilla de respuestas).
  const links = (
    <>
      {x.grabacion_url && <a className="btn" href={x.grabacion_url} target="_blank" rel="noopener noreferrer">Ver grabación ↗</a>}
      {x.situacional_url && <a className="btn" href={x.situacional_url} target="_blank" rel="noopener noreferrer">Ver situacional ↗</a>}
      {x.info_plataforma_url && <a className="btn" href={x.info_plataforma_url} target="_blank" rel="noopener noreferrer">Ver Info plataforma ↗</a>}
      {x.especializaciones_url && <a className="btn" href={x.especializaciones_url} target="_blank" rel="noopener noreferrer">Ver Especializaciones ↗</a>}
    </>
  );

  const moverOpc = ETAPAS.filter((e) => e.k !== 'no_avanza' && e.k !== x.etapa && !(e.soloUY && x.pais !== 'UY'));
  const selectMover = (
    <select
      className="inp"
      value={porCambio ? 'no_avanza' : ''}
      aria-label="Cambiar etapa"
      onChange={(e) => {
        const a = e.target.value as EtapaK;
        setPorCambio(a === 'no_avanza');
        // No avanza lleva motivo: en vez de moverla ya, lo pide, con el mail
        // frenado (acá se viene cuando la devolución ya se mandó aparte).
        if (a === 'no_avanza') {
          setPedirMotivo(true);
          setSinMail(true);
          setTimeout(() => motivoRef.current?.focus(), 0);
          return;
        }
        if (a && window.confirm(`¿Mover a ${x.nombre} a "${ETAPA[a].t}"? Es para excepciones: no sale ningún mail.`)) moverAMano(x, a, ctx);
      }}
    >
      <option value="">Cambiar etapa (sin mail)…</option>
      {moverOpc.map((e) => (
        <option key={e.k} value={e.k}>{e.t}</option>
      ))}
      {x.etapa !== 'no_avanza' && <option value="no_avanza">No avanza</option>}
    </select>
  );

  return (
    <div className="velo" onClick={(e) => e.target === e.currentTarget && ctx.cerrarFicha()}>
      <div className="panel" role="dialog" aria-modal="true" aria-label={`Ficha de ${x.nombre}`}>
        <div className="p-head">
          <div>
            <h2>
              {x.destacado ? '★ ' : ''}
              {x.nombre}
            </h2>
            <div className="p-meta">
              <span className={`tag ${x.pais}`}>{x.pais === 'AR' ? 'Argentina' : 'Uruguay'}</span>
              <span className={`pill ${x.etapa === 'no_avanza' ? 'r' : x.etapa === 'comenzo' ? 'g' : 'b'}`}>{et.t}</span>
              <span className="sub">
                {x.recruiter} · {d == null ? 'sin fecha de etapa' : d === 0 ? 'hoy' : `${d} días en esta etapa`}
              </span>
              {!['comenzo', 'no_avanza'].includes(x.etapa) && <BotonPasar x={x} ctx={ctx} />}
            </div>
          </div>
          <button ref={cerrarRef} className="cerrar" onClick={ctx.cerrarFicha}>Cerrar ✕</button>
        </div>

        {pedirMotivo || x.etapa !== 'no_avanza' ? (
          <div className="sec">
            <h3>{pedirMotivo ? 'Motivo de No avanza' : 'Acciones'}</h3>
            <div className="fila">
              <select ref={motivoRef} className="inp" value={motivo} onChange={(e) => setMotivo(e.target.value)} aria-label="Motivo de No avanza">
                <option value="">Motivo de No avanza…</option>
                {MOTIVOS.map((m) => <option key={m}>{m}</option>)}
              </select>
              <button
                className={porCambio ? 'btn d-no lleno' : 'btn d-no'}
                onClick={() => {
                  if (!motivo) {
                    ctx.toast('Elegí el motivo.');
                    motivoRef.current?.focus();
                  } else noAvanza(x, motivo, ctx, sinMail);
                }}
              >
                {porCambio ? 'Confirmar No avanza' : 'No avanza'}
              </button>
              {selectMover}
            </div>
            {porCambio && (
              <div style={{ marginTop: 8, fontSize: 12.5, color: 'var(--am)' }}>
                ⚠ Todavía sigue en {et.t}. {motivo ? 'Falta apretar "Confirmar No avanza".' : 'Elegí el motivo y apretá "Confirmar No avanza".'}
              </div>
            )}
            <div className="nota-mail" style={{ marginTop: 6 }}>
              {!motivo ? (
                sinMail ? 'No sale ningún mail.' : 'Elegí el motivo: acá vas a ver qué mail sale, y lo podés frenar.'
              ) : mailNoAvanza(x.etapa, motivo) ? (
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={sinMail ? { textDecoration: 'line-through' } : undefined}>
                    Sale &quot;{TEXTO_MAIL[mailNoAvanza(x.etapa, motivo)!]}&quot; desde {CASILLA[x.pais]}.
                  </span>
                  <span>
                    <input type="checkbox" checked={sinMail} onChange={(e) => setSinMail(e.target.checked)} /> No mandar mail
                  </span>
                </label>
              ) : (
                'Con este motivo, desde esta etapa, no sale ningún mail.'
              )}
            </div>
          </div>
        ) : (
          <div className="sec">
            <h3>No avanza</h3>
            <div className="fila">
              <span className="motivo">
                {x.motivo_no_avanza ?? 'Sin motivo'}
                {x.salio_en && ` · salió en ${ETAPA[x.salio_en as EtapaK]?.t ?? x.salio_en}`}
              </span>
              {selectMover}
            </div>
          </div>
        )}

        {x.etapa === 'entrevista' && (
          <div className="sec">
            <h3>
              Evaluación de la entrevista{' '}
              <span className={`guardado ${estadoGuardado === 'error' ? 'mal' : ''}`}>
                {estadoGuardado === 'guardando' ? 'Guardando…' : estadoGuardado === 'ok' ? '✓ Guardado' : estadoGuardado === 'error' ? 'No se guardó' : 'Se guarda sola'}
              </span>
            </h3>
            <div className="fila" style={{ marginBottom: 10 }}>
              <span className="lbl">Cuándo</span>
              <input
                className="inp"
                type="datetime-local"
                defaultValue={x.entrevista_at ? aLocal(x.entrevista_at) : ''}
                onBlur={(e) => {
                  const v = e.target.value ? new Date(e.target.value).toISOString() : null;
                  if (v !== x.entrevista_at) guardarCampos(x, { entrevista_at: v }, ctx);
                }}
                aria-label="Fecha y hora de la entrevista"
              />
            </div>
            {x.grabacion_url ? (
              <div className="graba">
                🎥 <b>Grabación encontrada</b>
                {x.entrevista_at && ` · ${fecha(x.entrevista_at, true)}`}
                <a className="btn" href={x.grabacion_url} target="_blank" rel="noopener noreferrer">Ver ↗</a>
              </div>
            ) : (
              <div className="graba no">
                🎥 Si la entrevista se grabó, el link aparece acá solo cuando Meet termina de guardarla (suele tardar un rato). Si no aparece:
                <input
                  className="inp"
                  style={{ flex: 1, minWidth: 180 }}
                  placeholder="Pegar el link de la grabación (Drive)"
                  onBlur={(e) => esLink(e.target.value) && guardarCampos(x, { grabacion_url: e.target.value.trim() }, ctx, 'Grabación guardada.')}
                  aria-label="Link de la grabación"
                />
              </div>
            )}
            <div style={{ marginTop: 10 }}>
              <span className="lbl">Antes de empezar</span>
              {REQS.map((r, i) => (
                <div key={r} className="preg">
                  <span className="q">{r}</span>
                  <span className="ev">
                    {(['Cumple', 'No cumple'] as const).map((t, k) => {
                      const v = k ? 0 : 1;
                      return (
                        <button
                          key={t}
                          className={ev.requisitos[i] === v ? `on ${k ? 'r' : 'g'}` : ''}
                          onClick={() => cambiarEv({ ...ev, requisitos: ev.requisitos.map((z, j) => (j === i ? v : z)) })}
                        >
                          {t}
                        </button>
                      );
                    })}
                  </span>
                </div>
              ))}
              {CONFIRMA.map(({ q, campo }, n) => {
                const i = REQS.length + n;
                const o = 10 + n;
                return (
                  <div key={campo} className="preg">
                    <span className="q">
                      {q}
                      <div className="sub obs-txt">{respForm === null ? 'Cargando lo que puso…' : respForm[campo] ? `Puso: ${respForm[campo]}` : 'Sin dato en el form.'}</div>
                    </span>
                    <span className="ev">
                      {(['Confirma', 'Cambió'] as const).map((t, k) => {
                        const v = k ? 0 : 1;
                        return (
                          <button
                            key={t}
                            className={ev.requisitos[i] === v ? `on ${k ? 'y' : 'g'}` : ''}
                            onClick={() => cambiarEv({ ...ev, requisitos: ev.requisitos.map((z, j) => (j === i ? v : z)) })}
                          >
                            {t}
                          </button>
                        );
                      })}
                    </span>
                    {ev.requisitos[i] === 0 && (
                      <textarea
                        className="inp obs"
                        rows={1}
                        placeholder="¿Qué cambió?"
                        aria-label={`Qué cambió: ${campo}`}
                        value={ev.observaciones[o] ?? ''}
                        onChange={(e) => cambiarEv({ ...ev, observaciones: ev.observaciones.map((z, j) => (j === o ? e.target.value : z)) })}
                      />
                    )}
                  </div>
                );
              })}
            </div>
            <div style={{ marginTop: 10 }}>
              <span className="lbl">Preguntas · ★ las que pesan</span>
              {PREG.map(([q, pesa, rep], i) => (
                <div key={q} className="preg">
                  <span className="q">
                    {i + 1}. {q}
                    {pesa && <b> ★</b>}
                    {rep && <div className="sub">↳ {rep}</div>}
                  </span>
                  <span className="ev">
                    {TXT_Q.map((t, v) => (
                      <button
                        key={t}
                        className={ev.preguntas[i] === v ? `on ${['g', 'y', 'r'][v]}` : ''}
                        onClick={() => cambiarEv({ ...ev, preguntas: ev.preguntas.map((z, j) => (j === i ? v : z)) })}
                      >
                        {t}
                      </button>
                    ))}
                  </span>
                  {/* textarea y no input: Enter hace punto y aparte (pedido de Talent). */}
                  <textarea
                    className="inp obs"
                    rows={Math.max(1, (ev.observaciones[i] ?? '').split('\n').length)}
                    placeholder="Observaciones"
                    aria-label={`Observaciones pregunta ${i + 1}`}
                    value={ev.observaciones[i] ?? ''}
                    onChange={(e) => cambiarEv({ ...ev, observaciones: ev.observaciones.map((z, j) => (j === i ? e.target.value : z)) })}
                  />
                </div>
              ))}
            </div>
            <div className="sugerida">
              <span className="lbl">Sugerida</span>
              <span className={`pill ${s.k || 'b'}`}>{s.t}</span>
              <span className="cuenta">
                <span className="ok">{cuenta[0]} Bien</span>
                <span style={{ color: 'var(--am)' }}>{cuenta[1]} A revisar</span>
                <span className="dif">{cuenta[2]} Mal</span>
              </span>
              <span className="lbl" style={{ marginLeft: 'auto' }}>Decisión final</span>
              <select
                className="inp"
                value={ev.decision_final ?? ''}
                onChange={(e) => decisionFinal(e.target.value as '' | 'avanza' | 'en_duda' | 'no_avanza')}
                aria-label="Decisión final"
              >
                <option value="">—</option>
                <option value="avanza">Avanza</option>
                <option value="en_duda">En duda</option>
                <option value="no_avanza">No avanza</option>
              </select>
            </div>
            <div className="nota-mail" style={{ marginTop: 6 }}>
              Avanza: sale el situacional. No avanza: pide el motivo y sale el mail que corresponde. En duda: no sale ningún mail; queda en Entrevista marcada hasta que lo charlen.
            </div>
          </div>
        )}

        {yaEntrevistada && (
          <div className="sec">
            <h3>
              Entrevista{' '}
              {entrev?.decision_final && (
                <span className={`pill ${entrev.decision_final === 'no_avanza' ? 'r' : entrev.decision_final === 'en_duda' ? 'y' : 'g'}`}>
                  {TXT_DEC[entrev.decision_final]}
                </span>
              )}
            </h3>
            {/* La grabación suele llegar cuando ya pasó a Situacional (pasó con Octavio, 17/12):
                el campo de la etapa Entrevista ya no se ve, así que se puede pegar acá. */}
            {!x.grabacion_url && (
              <div className="graba no" style={{ marginBottom: 8 }}>
                🎥 Sin grabación.
                <input
                  className="inp"
                  style={{ flex: 1, minWidth: 180 }}
                  placeholder="Pegar el link de la grabación (Drive)"
                  onBlur={(e) => esLink(e.target.value) && guardarCampos(x, { grabacion_url: e.target.value.trim() }, ctx, 'Grabación guardada.')}
                  aria-label="Link de la grabación"
                />
              </div>
            )}
            {evHecha ? (
              <>
                <div className="sub">
                  Hecha con {entrev ? recruiterEn(x, movs, entrev.updated_at) : x.recruiter} · {cuenta[0]} Bien · {cuenta[1]} A revisar · {cuenta[2]} Mal · sugerida: {s.t}
                </div>
                <div className="fila" style={{ marginTop: 8 }}>
                  <button className="btn" onClick={() => setVerEval((v) => !v)}>{verEval ? 'Ocultar evaluación' : 'Ver evaluación completa'}</button>
                  {links}
                </div>
                {verEval && (
                  <div style={{ marginTop: 8 }}>
                    {REQS.map((r, i) => (
                      <div key={r} className="preg">
                        <span className="q">{r}</span>
                        <span className={ev.requisitos[i] === 0 ? 'dif' : 'sub'}>{ev.requisitos[i] == null ? '—' : ev.requisitos[i] ? 'Cumple' : 'No cumple'}</span>
                      </div>
                    ))}
                    {CONFIRMA.map(({ q, campo }, n) => {
                      const v = ev.requisitos[REQS.length + n];
                      const nota = ev.observaciones[10 + n];
                      return (
                        <div key={campo} className="preg">
                          <span className="q">
                            {q}
                            {respForm?.[campo] && <div className="sub obs-txt">Puso: {respForm[campo]}</div>}
                            {v === 0 && nota && <div className="sub obs-txt">Cambió: {nota}</div>}
                          </span>
                          <span className="sub" style={v === 0 ? { color: 'var(--am)' } : undefined}>{v == null ? '—' : v ? 'Confirma' : 'Cambió'}</span>
                        </div>
                      );
                    })}
                    {PREG.map(([q, pesa], i) => (
                      <div key={q} className="preg">
                        <span className="q">
                          {i + 1}. {q}
                          {pesa && <b> ★</b>}
                          {ev.observaciones[i] && <div className="sub obs-txt">{ev.observaciones[i]}</div>}
                        </span>
                        <span className={ev.preguntas[i] === 2 ? 'dif' : ev.preguntas[i] === 1 ? '' : 'sub'} style={ev.preguntas[i] === 1 ? { color: 'var(--am)' } : undefined}>
                          {ev.preguntas[i] == null ? '—' : TXT_Q[ev.preguntas[i]!]}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="sub">No hay evaluación cargada en la Matrix{x.importado ? ' (viene de la planilla)' : ''}.</div>
                {(x.grabacion_url || x.situacional_url || x.info_plataforma_url || x.especializaciones_url) && (
                  <div className="fila" style={{ marginTop: 8 }}>{links}</div>
                )}
              </>
            )}
            <div className="nota-mail" style={{ marginTop: 6 }}>Queda en la ficha en todas las etapas que siguen, también cuando ya comenzó.</div>
          </div>
        )}

        {x.etapa === 'tyc' && (
          <div className="sec">
            <h3>Términos y condiciones</h3>
            <div className="preg">
              <span className="q">
                Mail de T&amp;C <span className="sub">· {x.tyc_enviado_at ? `salió ${fecha(x.tyc_enviado_at, true)}` : 'sin fecha'} · avisa que llega el contrato</span>
              </span>
              <span />
            </div>
            <div className="preg">
              <span className="q">
                Contrato enviado <span className="sub">· el sobre de DocuSign, a mano</span>
              </span>
              <span className="ev">
                <button className={x.contrato_enviado_at ? 'on g' : ''} onClick={() => tildar(x, 'contrato_enviado_at', ctx)}>
                  {x.contrato_enviado_at ? `✓ ${fecha(x.contrato_enviado_at)}` : 'Marcar hecho'}
                </button>
              </span>
            </div>
            <div className="preg">
              <span className="q">
                Firmó y datos OK{' '}
                <span className="sub">
                  · firmó en DocuSign y revisaste que nombre, documento, {x.pais === 'UY' ? 'RUT' : 'CUIT'} y mail coincidan con Info plataforma
                </span>
              </span>
              <span className="ev">
                <button className={x.tyc_firmado_at ? 'on g' : ''} onClick={() => tildar(x, 'tyc_firmado_at', ctx)}>
                  {x.tyc_firmado_at ? `✓ ${fecha(x.tyc_firmado_at)}` : 'Marcar hecho'}
                </button>
              </span>
            </div>
            {textoFirma(x) && (
              <div className={`propone ${textoFirma(x)!.k === 'ok' ? 'g' : 'y'}`} style={{ margin: '8px 0 0', flexDirection: 'column', gap: 0 }}>
                <b>{textoFirma(x)!.k === 'ok' ? '✓' : '⚠'} {textoFirma(x)!.t}</b>
                {!!x.tyc_control?.items.length && (
                  <ul>
                    {x.tyc_control.items.map((i) => (
                      <li key={i.campo}>
                        {i.campo}: {i.estado === 'ok' ? 'coincide' : i.estado === 'distinto' ? 'NO coincide' : i.estado === 'vacio' ? 'lo dejó vacío' : 'la Matrix no tiene con qué compararlo'}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div className="nota-mail" style={{ marginTop: 6 }}>
              La Matrix lee la constancia del aviso de DocuSign y compara nombre, mail, {x.pais === 'UY' ? 'RUT' : 'CUIT y DNI'} con lo que puso en el
              form; no guarda los datos. Matrícula, domicilio y teléfono no tiene con qué compararlos: esos se miran con Info plataforma
              antes de tildar. Los datos bancarios no se traen a la Matrix.
            </div>
          </div>
        )}

        {(x.etapa === 'activar' || x.etapa === 'comenzo') && (
          <div className="sec">
            <h3>Activar perfil</h3>
            {(
              [
                ['perfil', 'Perfil activado', x.perfil_activado_at, ' · manda "Comienza la experiencia" (con los links de los grupos) y pasa a Comenzó'],
                ['caro', 'WhatsApp agendado (Caro)', x.wpp_caro_at, ' · a mano, sin mail'],
                ['orne', 'WhatsApp agendado (Orne)', x.wpp_orne_at, ' · a mano, sin mail'],
              ] as const
            ).map(([k, t, v, nota]) => (
              <div key={k} className="preg">
                <span className="q">
                  {t} <span className="sub">{nota}</span>
                </span>
                <span className="ev">
                  <button
                    className={v ? 'on g' : ''}
                    onClick={() => {
                      if (k === 'perfil') {
                        if (x.etapa === 'activar' && !v) perfilActivado(x, ctx);
                      } else tildar(x, k === 'caro' ? 'wpp_caro_at' : 'wpp_orne_at', ctx);
                    }}
                  >
                    {v ? '✓ Hecho' : 'Marcar hecho'}
                  </button>
                </span>
              </div>
            ))}
            <div className="fila" style={{ marginTop: 8 }}>
              <input
                className="inp mono"
                defaultValue={x.telefono ?? ''}
                placeholder="Teléfono"
                aria-label="Teléfono"
                style={{ width: 170 }}
                onBlur={(e) => e.target.value.trim() !== (x.telefono ?? '') && guardarCampos(x, { telefono: e.target.value.trim() || null }, ctx, 'Teléfono guardado.')}
              />
              <button className="btn" disabled={!x.telefono} onClick={() => descargarContacto(x)}>📇 Guardar contacto</button>
              <span className="nota-mail">
                Se guarda como &quot;{x.nombre} {x.pais === 'AR' ? '🇦🇷' : '🇺🇾'}&quot;, para reconocerla cuando entre a los grupos. No frena nada: se puede agendar
                después de activar el perfil.
              </span>
            </div>
          </div>
        )}

        {x.pais === 'UY' && (
          <div className="sec">
            <h3>
              Unipersonal (DGI){' '}
              <span className={`pill ${x.dgi_recibido_at ? 'g' : x.dgi_excepcion ? 'y' : 'r'}`}>
                {x.dgi_recibido_at ? 'Comprobante recibido' : x.dgi_excepcion ? 'Excepción: sin comprobante' : 'Falta el comprobante'}
              </span>
            </h3>
            {x.dgi_recibido_at ? (
              <div className="fila">
                <span className="sub">Recibido el {fecha(x.dgi_recibido_at)}</span>
                {x.dgi_link && esLink(x.dgi_link) && (
                  <a className="btn" href={x.dgi_link} target="_blank" rel="noopener noreferrer">Ver comprobante ↗</a>
                )}
              </div>
            ) : (
              <>
                <div className="fila">
                  <input className="inp" value={dgiLink} onChange={(e) => setDgiLink(e.target.value)} placeholder="Link al comprobante (opcional)" aria-label="Link al comprobante" style={{ flex: 1, minWidth: 180 }} />
                  <button className="btn d-av" onClick={() => llegoComprobante(x, ctx, dgiLink)}>Llegó el comprobante</button>
                </div>
                <div className="nota-mail" style={{ marginTop: 6 }}>
                  La propuesta de Uruguay lo pide. {x.etapa === 'propuesta' ? `Al marcarlo sale desde ${CASILLA.UY} el mail con el link de agenda de ${x.recruiter}. ` : ''}
                  Sin comprobante no agenda entrevista. Si hay una excepción, se marca acá y se mueve a mano a &quot;Link de agenda&quot;.
                </div>
                <label className="sub fila" style={{ marginTop: 6, cursor: 'pointer' }}>
                  <input type="checkbox" checked={x.dgi_excepcion} onChange={(e) => guardarCampos(x, { dgi_excepcion: e.target.checked }, ctx)} />
                  Excepción: sigue sin comprobante
                </label>
              </>
            )}
          </div>
        )}

        <div className="sec">
          <h3>Datos</h3>
          <div className="fila">
            <input
              className="inp"
              type="email"
              defaultValue={x.email ?? ''}
              placeholder="Mail"
              aria-label="Mail"
              style={{ flex: 1, minWidth: 200 }}
              onBlur={(e) => e.target.value.trim() !== (x.email ?? '') && guardarCampos(x, { email: e.target.value.trim() || null }, ctx, 'Mail guardado. Los próximos mails van a esta dirección.')}
            />
            {x.etapa !== 'activar' && x.etapa !== 'comenzo' && (
              <input
                className="inp mono"
                defaultValue={x.telefono ?? ''}
                placeholder="Teléfono"
                aria-label="Teléfono"
                style={{ width: 170 }}
                onBlur={(e) => e.target.value.trim() !== (x.telefono ?? '') && guardarCampos(x, { telefono: e.target.value.trim() || null }, ctx, 'Teléfono guardado.')}
              />
            )}
            <label className="sub fila" style={{ cursor: 'pointer' }}>
              <input type="checkbox" checked={x.destacado} onChange={(e) => guardarCampos(x, { destacado: e.target.checked }, ctx)} /> ★ Destacada
            </label>
          </div>
        </div>

        <div className="sec">
          <h3>Mails</h3>
          <AvisoCancelacion citas={citas} ctx={ctx} />
          <AvisoInvitada x={x} citas={citas} ctx={ctx} />
          <AvisoRespuesta procesoId={x.id} resps={resps} ctx={ctx} />
          {mails.length === 0 ? (
            <div className="sub">Todavía no se anotó ningún mail.</div>
          ) : (
            <ul className="mails">
              {mails
                .slice()
                .sort((a, b) => (a.created_at < b.created_at ? -1 : 1))
                .map((m) => (
                  <li key={m.id}>
                    <b>{TEXTO_MAIL[m.tipo]}</b> · {fecha(m.created_at, true)} desde {CASILLA[m.pais]}
                    {m.recruiter && ['propuesta', 'agenda_uy'].includes(m.tipo) && m.pais === 'AR' ? ` con la agenda de ${m.recruiter}` : ''}{' '}
                    <span className={`pill ${m.estado === 'enviado' ? 'g' : m.estado === 'error' ? 'r' : m.estado === 'pendiente' ? 'y' : 'b'}`} style={{ padding: '0 6px' }}>
                      {m.estado === 'enviado'
                        ? `enviado ${fecha(m.enviado_at, true)}`
                        : m.estado === 'pendiente' && m.salir_desde && new Date(m.salir_desde).getTime() > Date.now()
                          ? `sale ${fecha(m.salir_desde, true)}`
                          : m.estado}
                    </span>
                    {m.estado === 'pendiente' && m.salir_desde && new Date(m.salir_desde).getTime() > Date.now() && (
                      <button
                        className="lnk"
                        style={{ marginLeft: 6, background: 'none', border: 0, padding: 0, cursor: 'pointer', textDecoration: 'underline', color: 'inherit', font: 'inherit' }}
                        onClick={() =>
                          cancelarMail(m.id)
                            .then(() => ctx.recargarProcesos())
                            .then(() => ctx.toast(`"${TEXTO_MAIL[m.tipo]}" frenado: no sale.`))
                            .catch(ctx.fallo)
                        }
                      >
                        No mandar
                      </button>
                    )}
                    {m.estado === 'error' && m.error && <div className="dif" style={{ fontWeight: 400 }}>{m.error}</div>}
                  </li>
                ))}
            </ul>
          )}
          {citas.length > 0 && (
            <>
              <h3 style={{ marginTop: 10 }}>
                Agenda <Reprog citas={citas} />
              </h3>
              <HistorialCitas citas={citas} ctx={ctx} />
            </>
          )}
          {resps.length > 0 && (
            <>
              <h3 style={{ marginTop: 10 }}>Respuestas</h3>
              <ListaRespuestas resps={resps} />
            </>
          )}
        </div>

        <div className="sec">
          <h3>Historial</h3>
          {movs.length === 0 ? (
            <div className="sub">{x.importado ? 'Viene de la planilla: no hay fechas de los pasos anteriores.' : 'Sin movimientos.'}</div>
          ) : (
            <ul className="mails">
              {movs
                .slice()
                .sort((a, b) => (a.created_at < b.created_at ? -1 : 1))
                .map((m) => (
                  <li key={m.id}>
                    <span className="mono">{fecha(m.created_at, true)}</span> ·{' '}
                    {esTraspaso(m) ? (
                      <b>{m.motivo}</b>
                    ) : (
                      <>
                        <b>
                          {m.de_etapa ? `${ETAPA[m.de_etapa as EtapaK]?.t ?? m.de_etapa} → ` : ''}
                          {ETAPA[m.a_etapa as EtapaK]?.t ?? m.a_etapa}
                        </b>
                        {m.motivo && ` · ${m.motivo}`}
                      </>
                    )}{' '}
                    · {m.hecho_por}
                  </li>
                ))}
            </ul>
          )}
        </div>

        <div className="sec">
          <h3>Postulación</h3>
          {post ? (
            <BloquePostulacion p={post} c={cruce} />
          ) : (
            <div className="sub">{x.importado ? 'Viene de la planilla Proceso y Contratos: no se pudo unir con una postulación del form.' : 'Sin postulación asociada.'}</div>
          )}
        </div>
      </div>
    </div>
  );
}

function normalizarEv(e: Entrev | null, id: string): Entrev {
  const v = VACIA(id);
  if (!e) return v;
  const rellenar = <T,>(a: T[] | null | undefined, n: number, x: T) => Array.from({ length: n }, (_, i) => (a?.[i] ?? x) as T);
  return {
    ...e,
    requisitos: rellenar(e.requisitos, REQS.length + CONFIRMA.length, null as number | null),
    preguntas: rellenar(e.preguntas, 10, null as number | null),
    observaciones: rellenar(e.observaciones, 10 + CONFIRMA.length, ''),
  };
}

const sinFecha = (e: Entrev): Omit<Entrev, 'updated_at'> => {
  const { updated_at: _u, ...resto } = e;
  void _u;
  return resto;
};

/** ISO → valor de <input type="datetime-local"> en hora local. */
function aLocal(iso: string): string {
  const d = new Date(iso);
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
}

/** vCard para guardar el contacto en el celu con la bandera del país. */
function descargarContacto(x: Proc) {
  const nombre = `${x.nombre} ${x.pais === 'AR' ? '🇦🇷' : '🇺🇾'}`;
  const vcf = ['BEGIN:VCARD', 'VERSION:3.0', `FN:${nombre}`, `N:;${nombre};;;`, `TEL;TYPE=CELL:${x.telefono ?? ''}`, x.email ? `EMAIL:${x.email}` : '', 'END:VCARD']
    .filter(Boolean)
    .join('\r\n');
  const url = URL.createObjectURL(new Blob([vcf], { type: 'text/vcard;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${x.nombre}.vcf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
