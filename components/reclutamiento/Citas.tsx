'use client';

import { useState } from 'react';
import { cancelacionSinVer, citasUnicas, fecha, marcarCambioReclu, marcarCancelacionReclu, marcarCancelacionVista, reprogramaciones, type CitaRow } from './datos';
import type { Ctx } from './Tablero';

/**
 * Lo que viene de las agendas (docs/reclutamiento-tablero.md, "Agenda").
 * Reprogramar no avisa: suma al ↻, que se pone ámbar desde la tercera vez
 * (hay quien reprograma cinco). Cancelar sí avisa, hasta Visto o hasta que
 * vuelva a reservar.
 * Calendar no dice quién movió o canceló el evento: si fue la recruiter, lo
 * marca con "Fue la reclu" y ese cambio no suma al ↻ del postulante.
 */

export const REPROG_AMBAR = 3;

export function Reprog({ citas }: { citas: CitaRow[] }) {
  const n = reprogramaciones(citas);
  if (!n) return null;
  return (
    <span className={`reprog ${n >= REPROG_AMBAR ? 'mucho' : ''}`} title={`Cambió la entrevista ${n} ${n === 1 ? 'vez' : 'veces'}`}>
      ↻ {n}
    </span>
  );
}

export function AvisoCancelacion({ citas, ctx }: { citas: CitaRow[]; ctx: Ctx }) {
  const c = cancelacionSinVer(citas);
  if (!c) return null;
  async function visto() {
    if (!ctx.userEmail || !c) return;
    try {
      const cuando = await marcarCancelacionVista(c.id, ctx.userEmail);
      ctx.citaVista(c.id, cuando);
    } catch (e) {
      ctx.fallo(e);
    }
  }
  return (
    <div className="resp reb">
      <span>
        ❌ Canceló la entrevista del {fecha(c.inicio, true)} · agenda de {c.recruiter}
      </span>
      <span className="resp-acc">
        <button onClick={visto} title="Ya lo vi: apagar el aviso">
          Visto
        </button>
        <button onClick={() => fueReclu(c, ctx)} title={`La canceló ${c.recruiter}, no el postulante`}>
          Fue la reclu
        </button>
      </span>
    </div>
  );
}

async function fueReclu(c: CitaRow, ctx: Ctx, deshacer = false) {
  if (!ctx.userEmail) return ctx.toast('No se sabe quién está usando el dashboard: volvé a entrar.', true);
  try {
    ctx.setCita(await marcarCancelacionReclu(c, deshacer ? null : c.recruiter, ctx.userEmail));
  } catch (e) {
    ctx.fallo(e);
  }
}

/** En la ficha: cada cita con sus horas anteriores. */
export function HistorialCitas({ citas, ctx }: { citas: CitaRow[]; ctx: Ctx }) {
  const [guardando, setGuardando] = useState(false);
  if (!citas.length) return null;
  const unicas = citasUnicas(citas);
  async function cambio(c: CitaRow, i: number, por: string | null) {
    setGuardando(true);
    try {
      ctx.setCita(await marcarCambioReclu(c, i, por));
    } catch (e) {
      ctx.fallo(e);
    } finally {
      setGuardando(false);
    }
  }
  // `marca`: el botón para decir que ese cambio lo hizo la recruiter (o deshacerlo).
  const filas: { t: string; txt: string; marca?: { por: string | null; hacer: () => void } }[] = [];
  for (const c of unicas) {
    const horas = [...(c.historial ?? []).map((h) => h.inicio), c.inicio];
    filas.push({ t: c.created_at, txt: `Reservó para el ${fecha(horas[0], true)} (agenda de ${c.recruiter})` });
    (c.historial ?? []).forEach((h, i) =>
      filas.push({
        t: h.cambio_at,
        txt: h.por ? `${h.por} la pasó al ${fecha(horas[i + 1], true)}` : `La pasó al ${fecha(horas[i + 1], true)}`,
        marca: { por: h.por ?? null, hacer: () => cambio(c, i, h.por ? null : c.recruiter) },
      }),
    );
    if (c.estado === 'cancelada' && c.cancelada_at)
      filas.push({
        t: c.cancelada_at,
        txt: c.cancelada_por ? `${c.cancelada_por} canceló la del ${fecha(c.inicio, true)}` : `Canceló la del ${fecha(c.inicio, true)}`,
        marca: { por: c.cancelada_por ?? null, hacer: () => fueReclu(c, ctx, !!c.cancelada_por) },
      });
  }
  filas.sort((a, b) => (a.t < b.t ? -1 : 1));
  return (
    <ul className="mails">
      {filas.map((f, i) => (
        <li key={i}>
          {fecha(f.t, true)} · {f.txt}
          {f.marca && (
            <>
              {' '}
              <button
                className="lnk"
                style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', textDecoration: 'underline', color: 'var(--t3)', font: 'inherit' }}
                disabled={guardando}
                onClick={f.marca.hacer}
                title={f.marca.por ? 'Volver a contarlo como cambio del postulante' : 'Lo hizo la recruiter: no suma al ↻ del postulante'}
              >
                {f.marca.por ? 'deshacer' : 'Fue la reclu'}
              </button>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
