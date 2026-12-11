'use client';

import { fecha, linkHilo, marcarRespuestasVistas, type RespRow } from './datos';
import type { Ctx } from './Tablero';

/**
 * Aviso de que la persona contestó un mail (docs/reclutamiento-tablero.md,
 * "Respuestas"). Se lee y se contesta en Gmail: acá solo el aviso, el link al
 * hilo y "Visto". Moverla de etapa también lo apaga.
 */

function texto(rs: RespRow[]): string {
  const ult = rs[rs.length - 1];
  if (rs.every((r) => r.rebote)) return `⚠️ El mail no se pudo entregar · ${fecha(ult.recibida_at, true)}`;
  const adj = rs.some((r) => r.con_adjunto && !r.rebote);
  const n = rs.filter((r) => !r.rebote).length;
  return `${adj ? '📎' : '✉️'} Respondió${adj ? ' con adjunto' : ''}${n > 1 ? ` (${n} mensajes)` : ''} · ${fecha(ult.recibida_at, true)}`;
}

export function AvisoRespuesta({ procesoId, resps, ctx }: { procesoId: string; resps: RespRow[]; ctx: Ctx }) {
  const sinVer = resps
    .filter((r) => !r.vista_at)
    .sort((a, b) => (a.recibida_at < b.recibida_at ? -1 : 1));
  if (!sinVer.length) return null;
  const ult = sinVer[sinVer.length - 1];

  async function visto() {
    if (!ctx.userEmail) return;
    try {
      const cuando = await marcarRespuestasVistas(procesoId, ctx.userEmail);
      ctx.respuestasVistas(procesoId, cuando);
    } catch (e) {
      ctx.fallo(e);
    }
  }

  return (
    <div className={`resp ${sinVer.every((r) => r.rebote) ? 'reb' : ''}`}>
      <span>{texto(sinVer)}</span>
      <span className="resp-acc">
        <a href={linkHilo(ult)} target="_blank" rel="noreferrer">
          Abrir en Gmail ↗
        </a>
        <button onClick={visto} title="Ya lo leí: apagar el aviso">
          Visto
        </button>
      </span>
    </div>
  );
}

/** En la ficha: todas, también las ya vistas, con quién las vio. */
export function ListaRespuestas({ resps }: { resps: RespRow[] }) {
  if (!resps.length) return null;
  return (
    <ul className="mails">
      {resps
        .slice()
        .sort((a, b) => (a.recibida_at < b.recibida_at ? -1 : 1))
        .map((r) => (
          <li key={r.id}>
            <b>{r.rebote ? 'No se pudo entregar' : r.con_adjunto ? 'Respondió con adjunto' : 'Respondió'}</b> · {fecha(r.recibida_at, true)} ·{' '}
            <a href={linkHilo(r)} target="_blank" rel="noreferrer">
              abrir en Gmail ↗
            </a>{' '}
            <span className={`pill ${r.vista_at ? 'b' : 'y'}`} style={{ padding: '0 6px' }}>
              {r.vista_at ? `visto${r.vista_por ? ` por ${r.vista_por.split('@')[0]}` : ''}` : 'sin ver'}
            </span>
          </li>
        ))}
    </ul>
  );
}
