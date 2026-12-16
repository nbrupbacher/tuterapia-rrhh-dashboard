'use client';

import { useState } from 'react';
import { ignorarInvitada, otraInvitada, pasarRecruiter, RECRUITERS, type CitaRow, type Proc } from './datos';
import type { Ctx } from './Tablero';

/**
 * Pasar el proceso a la otra recruiter (docs/reclutamiento-tablero.md,
 * "Pasar el proceso"). Queda en el historial con quién lo hizo.
 */

async function pasar(x: Proc, a: string, nota: string, ctx: Ctx, invitada?: CitaRow | null) {
  if (!ctx.userEmail) return ctx.toast('No se sabe quién está usando el dashboard: volvé a entrar.', true);
  try {
    const nuevo = await pasarRecruiter(x, a, nota, ctx.userEmail);
    ctx.setProc(nuevo);
    // El aviso de "también está invitada" ya no hace falta.
    if (invitada) ctx.setCita(await ignorarInvitada(invitada, ctx.userEmail).catch(() => invitada));
    ctx.recargarProcesos();
    ctx.toast(`${x.nombre} ahora es de ${a}.`);
  } catch (e) {
    ctx.fallo(e);
  }
}

const otra = (r: string) => RECRUITERS.find((z) => z !== r) ?? RECRUITERS[0];

/** En la ficha, al lado del nombre de la recruiter. */
export function BotonPasar({ x, ctx }: { x: Proc; ctx: Ctx }) {
  const [abierto, setAbierto] = useState(false);
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);
  const a = otra(x.recruiter);
  if (!abierto)
    return (
      <button className="btn" style={{ padding: '2px 8px', fontSize: 12 }} onClick={() => setAbierto(true)} title={`Pasarle el proceso a ${a}`}>
        Pasar a {a}
      </button>
    );
  return (
    <span className="fila" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
      <input
        autoFocus
        value={nota}
        onChange={(e) => setNota(e.target.value)}
        placeholder="Por qué (opcional)"
        style={{ width: 200 }}
        onKeyDown={(e) => e.key === 'Escape' && setAbierto(false)}
      />
      <button
        className="btn d-av"
        disabled={guardando}
        onClick={async () => {
          setGuardando(true);
          await pasar(x, a, nota, ctx);
          setGuardando(false);
          setAbierto(false);
          setNota('');
        }}
      >
        Pasar a {a}
      </button>
      <button className="btn" onClick={() => setAbierto(false)}>Cancelar</button>
    </span>
  );
}

/** En la tarjeta y la ficha: la otra recruiter también está en el evento. */
export function AvisoInvitada({ x, citas, ctx }: { x: Proc; citas: CitaRow[]; ctx: Ctx }) {
  const c = otraInvitada(x, citas);
  if (!c) return null;
  async function sigue() {
    if (!ctx.userEmail || !c) return;
    try {
      ctx.setCita(await ignorarInvitada(c, ctx.userEmail));
    } catch (e) {
      ctx.fallo(e);
    }
  }
  return (
    <div className="resp inv">
      <span>👥 {c.recruiter} también está en la entrevista</span>
      <span className="resp-acc">
        <button onClick={() => pasar(x, c.recruiter, `la invitó a la entrevista`, ctx, c)} title={`El proceso pasa a ${c.recruiter} y queda en el historial`}>
          Pasar a {c.recruiter}
        </button>
        <button onClick={sigue} title={`${c.recruiter} solo acompaña: apagar el aviso`}>
          Sigue con {x.recruiter}
        </button>
      </span>
    </div>
  );
}
