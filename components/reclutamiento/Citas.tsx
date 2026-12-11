'use client';

import { cancelacionSinVer, fecha, marcarCancelacionVista, reprogramaciones, type CitaRow } from './datos';
import type { Ctx } from './Tablero';

/**
 * Lo que viene de las agendas (docs/reclutamiento-tablero.md, "Agenda").
 * Reprogramar no avisa: suma al ↻, que se pone ámbar desde la tercera vez
 * (hay quien reprograma cinco). Cancelar sí avisa, hasta Visto o hasta que
 * vuelva a reservar.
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
      </span>
    </div>
  );
}

/** En la ficha: cada cita con sus horas anteriores. */
export function HistorialCitas({ citas }: { citas: CitaRow[] }) {
  if (!citas.length) return null;
  const filas: { t: string; cuando: string; txt: string }[] = [];
  for (const c of citas) {
    const horas = [...(c.historial ?? []).map((h) => h.inicio), c.inicio];
    filas.push({ t: c.created_at, cuando: c.created_at, txt: `Reservó para el ${fecha(horas[0], true)} (agenda de ${c.recruiter})` });
    (c.historial ?? []).forEach((h, i) => filas.push({ t: h.cambio_at, cuando: h.cambio_at, txt: `La pasó al ${fecha(horas[i + 1], true)}` }));
    if (c.estado === 'cancelada' && c.cancelada_at) filas.push({ t: c.cancelada_at, cuando: c.cancelada_at, txt: `Canceló la del ${fecha(c.inicio, true)}` });
  }
  filas.sort((a, b) => (a.t < b.t ? -1 : 1));
  return (
    <ul className="mails">
      {filas.map((f, i) => (
        <li key={i}>
          {fecha(f.cuando, true)} · {f.txt}
        </li>
      ))}
    </ul>
  );
}
