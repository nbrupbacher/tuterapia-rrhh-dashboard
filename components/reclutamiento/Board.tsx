'use client';

import { useState } from 'react';
import type { PaisFilter } from '@/lib/types';
import { avanzar, llegoComprobante, moverAMano, siguienteEtapa, tildar } from './acciones';
import {
  ARCHIVO,
  ETAPA,
  ETAPAS,
  MOTIVOS,
  RECRUITERS,
  archivada,
  cuando,
  dias,
  faltaDgi,
  faltaWpp,
  porHoraDeEntrevista,
  sugerida,
  textoFirma,
  vencido,
  type EtapaK,
  type Entrev,
  type Proc,
  type RespRow,
  type CitaRow,
} from './datos';
import type { Ctx } from './Tablero';
import { AvisoRespuesta } from './Respuestas';
import { AvisoCancelacion, Reprog } from './Citas';
import { AvisoInvitada } from './Traspaso';

const FINALES: EtapaK[] = ['comenzo', 'no_avanza'];
const orden = (k: EtapaK) => ETAPAS.findIndex((e) => e.k === k);

export function Board({ procs, pais, entrevs, resps, citas, ctx }: { procs: Proc[]; pais: PaisFilter; entrevs: Entrev[]; resps: RespRow[]; citas: CitaRow[]; ctx: Ctx }) {
  const [rec, setRec] = useState<'T' | string>('T');
  const [motF, setMotF] = useState('');
  const [arrastrando, setArrastrando] = useState<string | null>(null);
  const [sobre, setSobre] = useState<EtapaK | null>(null);
  const ahora = Date.now();

  const vis = procs.filter((x) => rec === 'T' || x.recruiter === rec);
  const evPor = new Map(entrevs.map((e) => [e.proceso_id, e]));
  const respPor = new Map<string, RespRow[]>();
  for (const r of resps) respPor.set(r.proceso_id, [...(respPor.get(r.proceso_id) ?? []), r]);
  const citaPor = new Map<string, CitaRow[]>();
  for (const c of citas) citaPor.set(c.proceso_id, [...(citaPor.get(c.proceso_id) ?? []), c]);

  function soltar(destino: EtapaK) {
    const x = procs.find((p) => p.id === arrastrando);
    setArrastrando(null);
    setSobre(null);
    if (!x || destino === x.etapa) return;
    if (destino === 'no_avanza') return ctx.abrirFicha(x.id, true);
    const sig = x.etapa === 'propuesta' && x.pais === 'AR' ? 'entrevista' : siguienteEtapa(x.etapa);
    if (destino === sig || (['propuesta', 'agenda'].includes(x.etapa) && destino === 'entrevista')) avanzar(x, ctx);
    // Para atrás se puede, para corregir un error (por ejemplo un perfil mal
    // activado): sin mail, con confirmación, y queda en el historial como "A mano".
    else if (orden(destino) < orden(x.etapa)) {
      if (window.confirm(`¿Volver a ${x.nombre} a "${ETAPA[destino].t}"? No sale ningún mail.`)) moverAMano(x, destino, ctx);
    } else ctx.toast(`Se avanza de a una etapa: ${ETAPA[x.etapa].t} → ${sig ? ETAPA[sig].t : '—'}. Para excepciones: "Mover a mano" en la ficha.`);
  }

  return (
    <>
      <div className="tablero-top">
        <span className="lbl">Recruiter</span>
        <div className="seg" role="group" aria-label="Filtrar por recruiter">
          {['T', ...RECRUITERS].map((r) => (
            <button key={r} className={rec === r ? 'on' : ''} onClick={() => setRec(r)}>
              {r === 'T' ? 'Todas' : r}
            </button>
          ))}
        </div>
        <span className="sub">
          Click en el nombre para abrir la ficha. Arrastrá o usá los botones para avanzar. Desde cualquier etapa puede pasar a{' '}
          <b style={{ color: 'var(--rt)' }}>No avanza</b>, con su motivo.
        </span>
      </div>
      {procs.length === 0 && (
        <div className="err">
          Todavía no hay nadie en proceso. Se suman desde &quot;Para revisar&quot; con Orne o Belu.
        </div>
      )}
      <div className="board-wrap">
        <div className="board">
          {ETAPAS.map((et) => {
            if (et.soloUY && pais === 'AR') return null;
            let cs = vis.filter((x) => x.etapa === et.k);
            const total = cs.length;
            if (FINALES.includes(et.k)) cs = cs.filter((x) => !archivada(x, ahora));
            if (et.k === 'no_avanza' && motF) cs = cs.filter((x) => x.motivo_no_avanza === motF);
            // Entrevista: por día y horario (pedido de Talent). El resto: destacados
            // primero; después los que más esperan.
            if (et.k === 'entrevista') cs.sort(porHoraDeEntrevista);
            else
              cs.sort(
                (a, b) =>
                  Number(b.destacado) - Number(a.destacado) ||
                  Date.parse(a.etapa_desde ?? a.created_at) - Date.parse(b.etapa_desde ?? b.created_at),
              );
            return (
              <div
                key={et.k}
                className={`col ${et.k === 'no_avanza' ? 'noav' : ''} ${sobre === et.k ? 'drop' : ''}`}
                onDragOver={(e) => {
                  if (!arrastrando) return;
                  e.preventDefault();
                  setSobre(et.k);
                }}
                onDragLeave={() => setSobre((s) => (s === et.k ? null : s))}
                onDrop={(e) => {
                  e.preventDefault();
                  soltar(et.k);
                }}
              >
                <div className="col-head">
                  <h3>
                    {et.t}
                    <span className="mono">{cs.length}</span>
                  </h3>
                  {et.k === 'no_avanza' && (
                    <select value={motF} onChange={(e) => setMotF(e.target.value)} aria-label="Filtrar por motivo">
                      <option value="">Todos los motivos</option>
                      {MOTIVOS.map((m) => <option key={m}>{m}</option>)}
                    </select>
                  )}
                  <div className="que">
                    {et.que}
                    {et.limT && <span className="mono"> · plazo {et.limT}</span>}
                    {FINALES.includes(et.k) && <span className="mono"> · últimos {ARCHIVO} días · {total} en total</span>}
                  </div>
                </div>
                <div className="cards">
                  {cs.length ? (
                    cs.map((x) => (
                      <Tarjeta
                        key={x.id}
                        x={x}
                        ev={evPor.get(x.id) ?? null}
                        resps={respPor.get(x.id) ?? []}
                        citas={citaPor.get(x.id) ?? []}
                        ahora={ahora}
                        ctx={ctx}
                        arrastrada={arrastrando === x.id}
                        onDrag={(on) => {
                          setArrastrando(on ? x.id : null);
                          if (!on) setSobre(null);
                        }}
                      />
                    ))
                  ) : (
                    <span className="sub" style={{ padding: 4 }}>—</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

function Tarjeta({
  x,
  ev,
  resps,
  citas,
  ahora,
  ctx,
  arrastrada,
  onDrag,
}: {
  x: Proc;
  ev: Entrev | null;
  resps: RespRow[];
  citas: CitaRow[];
  ahora: number;
  ctx: Ctx;
  arrastrada: boolean;
  onDrag: (on: boolean) => void;
}) {
  const et = ETAPA[x.etapa];
  const venc = vencido(x, ahora);
  const d = dias(x.etapa_desde, ahora);
  const diasTxt = d == null ? 'sin fecha' : d === 0 ? 'hoy' : `${d} días acá`;
  const uy = x.pais === 'UY';
  const ok = (b: unknown) => (b ? 'ok' : 'no');
  const tilde = (b: unknown) => (b ? '✓' : '○');
  // Lo que todavía no se detecta solo es un click sobre la misma línea.
  const Check = ({ on, children, onClick, title }: { on: unknown; children: React.ReactNode; onClick?: () => void; title?: string }) =>
    onClick ? (
      <button className={ok(on)} onClick={onClick} title={title ?? 'Marcar a mano (después se marca solo)'}>
        {tilde(on)} {children}
      </button>
    ) : (
      <span className={ok(on)}>
        {tilde(on)} {children}
      </span>
    );

  let extra: React.ReactNode = null;
  if (x.etapa === 'propuesta') {
    extra = (
      <>
        <div className="meta"><span>{uy ? 'Esperando el comprobante DGI' : 'Esperando que agende'}</span></div>
        {venc && <div className="auto">⏰ {d} días sin {uy ? 'mandar el comprobante' : 'agendar'} · alerta solo para nosotras</div>}
        <div className="acc">
          {uy ? (
            <button className="btn d-av" onClick={() => llegoComprobante(x, ctx)}>Llegó el comprobante →</button>
          ) : (
            <button className="btn d-av" onClick={() => avanzar(x, ctx)} title="Con la reserva en la agenda pasa sola a Entrevista. A mano, si agendó por otro lado.">Agendó →</button>
          )}
        </div>
      </>
    );
  } else if (x.etapa === 'agenda') {
    extra = (
      <>
        <div className="check">
          <span className={x.dgi_recibido_at ? 'ok' : 'no'}>{x.dgi_recibido_at ? '✓ Comprobante DGI' : x.dgi_excepcion ? '✓ Sin comprobante (excepción)' : '○ Sin comprobante'}</span>
          <span className="no">○ Todavía no agendó</span>
        </div>
        {venc && <div className="auto">⏰ {d} días sin agendar · alerta solo para nosotras</div>}
        <div className="acc">
          <button className="btn d-av" onClick={() => avanzar(x, ctx)} title="Con la reserva en la agenda pasa sola a Entrevista. A mano, si agendó por otro lado.">Agendó →</button>
        </div>
      </>
    );
  } else if (x.etapa === 'entrevista') {
    const s = sugerida(ev);
    const n = (ev?.preguntas ?? []).filter((v) => v != null).length;
    extra = (
      <>
        {x.entrevista_at ? (
          <div className="meta">
            <span>{Date.parse(x.entrevista_at) < ahora ? `Fue ${cuando(x.entrevista_at, ahora).replace(/^[A-ZÁÉÍÓÚ]/, (c) => c.toLowerCase())}` : cuando(x.entrevista_at, ahora)}</span>
            <Reprog citas={citas} />
          </div>
        ) : (
          <div className="meta"><span className="sub">Sin fecha de entrevista</span></div>
        )}
        {ev?.decision_final === 'en_duda' && <div className="auto">⚑ En duda · lo charlan antes de decidir</div>}
        <div className="check">
          <span className={ok(n)}>{n ? `✓ Evaluación ${n}/10 · sugiere ${s.t}` : '○ Evaluación sin completar'}</span>
          {x.grabacion_url && <span className="ok">✓ Grabación encontrada</span>}
          {/* Lo tilda el formulario; puede llegar antes de pasarla a Situacional. */}
          {x.situacional_at && <span className="ok">✓ Ya respondió el situacional</span>}
          {x.situacional_url && <a className="lnk" href={x.situacional_url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>Ver situacional ↗</a>}
        </div>
      </>
    );
  } else if (x.etapa === 'situacional') {
    extra = (
      <div className="check">
        <Check on={x.situacional_at} onClick={() => tildar(x, 'situacional_at', ctx)}>
          {x.situacional_at ? 'Respondió el situacional' : 'Todavía no respondió'}
        </Check>
        {x.situacional_url && <a className="lnk" href={x.situacional_url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>Ver situacional ↗</a>}
      </div>
    );
  } else if (x.etapa === 'ultimos') {
    extra = (
      <div className="check">
        <Check on={x.info_plataforma_at} onClick={() => tildar(x, 'info_plataforma_at', ctx)}>Info plataforma</Check>
        {x.info_plataforma_url && <a className="lnk" href={x.info_plataforma_url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>Ver Info plataforma ↗</a>}
        <Check on={x.especializaciones_at} onClick={() => tildar(x, 'especializaciones_at', ctx)}>Especializaciones</Check>
        {x.especializaciones_url && <a className="lnk" href={x.especializaciones_url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>Ver Especializaciones ↗</a>}
      </div>
    );
  } else if (x.etapa === 'tyc') {
    extra = (
      <div className="check">
        {/* El sobre de DocuSign lo manda Talent a mano: sin este tilde no se sabe a quién ya se le mandó. */}
        <Check on={x.contrato_enviado_at} onClick={() => tildar(x, 'contrato_enviado_at', ctx)} title="Tildalo cuando mandes el sobre de DocuSign">
          {x.contrato_enviado_at ? 'Contrato enviado' : 'Falta enviar el contrato'}
        </Check>
        {/* Firma y control de datos van en el mismo tilde a propósito: así nadie
            tilda la firma sin comparar los datos con Info plataforma. */}
        <Check on={x.tyc_firmado_at} onClick={() => tildar(x, 'tyc_firmado_at', ctx)} title="Tildalo cuando firmó y revisaste que los datos coincidan con Info plataforma">
          {x.tyc_firmado_at ? 'Firmó · datos OK' : 'Falta firma y revisar datos'}
        </Check>
        {/* Lo detecta el script con el aviso de DocuSign; el tilde de arriba sigue siendo de Talent. */}
        {!x.tyc_firmado_at && textoFirma(x) && (
          <span className={textoFirma(x)!.k === 'ok' ? 'ok' : 'aviso'}>{textoFirma(x)!.k === 'ok' ? '✓ ' : '⚠ '}{textoFirma(x)!.t}</span>
        )}
      </div>
    );
    // Activar perfil: la tarjeta solo lleva el botón. Los links de los grupos van
    // en el mail de "Comienza la experiencia" y los WhatsApp se tildan en la ficha.
  } else if (x.etapa === 'comenzo' && faltaWpp(x)) {
    const f = [!x.wpp_caro_at && 'Caro', !x.wpp_orne_at && 'Orne'].filter(Boolean).join(' y ');
    extra = venc ? (
      <div className="auto">⏰ Falta WhatsApp: {f} · pasaron 30 días</div>
    ) : (
      <div className="check"><span className="no">○ Falta WhatsApp: {f}</span></div>
    );
  } else if (x.etapa === 'no_avanza') {
    extra = (
      <div className="motivo">
        {x.motivo_no_avanza ?? 'Sin motivo'}
        {x.salio_en && ` · salió en ${ETAPA[x.salio_en as EtapaK]?.t ?? x.salio_en}`}
      </div>
    );
  }
  const fueraPlazo =
    ['situacional', 'ultimos', 'tyc'].includes(x.etapa) && venc ? (
      <div className="auto">⏰ Fuera de plazo ({et.limT}), {d} días: no respondió a tiempo. No hay recordatorio.</div>
    ) : null;

  const bloqueo =
    x.etapa === 'ultimos' && !(x.info_plataforma_at && x.especializaciones_at)
      ? 'Faltan formularios'
      : ['entrevista', 'situacional'].includes(x.etapa) && faltaDgi(x)
        ? 'Falta el comprobante DGI'
        : null;
  // Comenzó se puede arrastrar para volver atrás; No avanza se saca desde la ficha.
  const arrastrable = x.etapa !== 'no_avanza';

  return (
    <div
      className={`card ${venc ? 'venc' : ''} ${arrastrada ? 'arr' : ''}`}
      draggable={arrastrable}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        onDrag(true);
      }}
      onDragEnd={() => onDrag(false)}
    >
      <div className="top">
        <span
          className="nom link"
          role="button"
          tabIndex={0}
          onClick={() => ctx.abrirFicha(x.id)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              ctx.abrirFicha(x.id);
            }
          }}
        >
          {x.destacado ? '★ ' : ''}
          {x.nombre}
        </span>
        <span className={`tag ${x.pais}`}>{x.pais}</span>
      </div>
      <div className="meta">
        <span>{x.recruiter}</span>
        <span>{diasTxt}</span>
        {x.importado && <span title="Cargado desde la planilla Proceso y Contratos">planilla</span>}
      </div>
      <AvisoCancelacion citas={citas} ctx={ctx} />
      <AvisoInvitada x={x} citas={citas} ctx={ctx} />
      <AvisoRespuesta procesoId={x.id} resps={resps} ctx={ctx} />
      {uy && faltaDgi(x) && x.etapa !== 'propuesta' && <span className="tagdgi">Falta comprobante DGI</span>}
      {extra}
      {fueraPlazo}
      {et.avanzar ? (
        <div className="acc">
          <button className="btn d-av" disabled={!!bloqueo} title={bloqueo ?? undefined} onClick={() => avanzar(x, ctx)}>
            {et.avanzar} →
          </button>
          <button className="btn d-no" onClick={() => ctx.abrirFicha(x.id, true)}>No avanza</button>
        </div>
      ) : x.etapa === 'propuesta' || x.etapa === 'agenda' ? (
        <div className="acc">
          <button className="btn d-no" onClick={() => ctx.abrirFicha(x.id, true)}>No avanza</button>
        </div>
      ) : null}
    </div>
  );
}
