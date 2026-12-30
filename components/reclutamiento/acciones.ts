/**
 * Botones del tablero y de la ficha → escrituras (tabla "Etapas" del spec).
 * Las usan la tarjeta y la ficha, así un mismo botón hace lo mismo en los
 * dos lugares.
 */
import { CASILLA, ETAPA, ORDEN, TEXTO_MAIL, actualizar, faltaDgi, fecha, horaDevolucion, mailNoAvanza, moverEtapa, type EtapaK, type Proc } from './datos';
import type { Ctx } from './Tablero';

const ahora = () => new Date().toISOString();

async function correr(ctx: Ctx, fn: (yo: string) => Promise<void>) {
  if (!ctx.userEmail) return ctx.toast('No se sabe quién está usando el dashboard: volvé a entrar.', true);
  try {
    await fn(ctx.userEmail);
  } catch (e) {
    ctx.fallo(e);
  }
}

/** Siguiente etapa con su botón. Se avanza de a una (spec). */
export function avanzar(x: Proc, ctx: Ctx) {
  return correr(ctx, async (yo) => {
    let n: Proc;
    switch (x.etapa) {
      case 'propuesta':
      case 'agenda':
        // "Agendó": después lo detecta la reserva en la agenda de Orne o Belu;
        // por ahora es este click, en el mismo lugar.
        if (x.etapa === 'propuesta' && faltaDgi(x)) {
          ctx.toast('Primero tiene que llegar el comprobante DGI (o moverla a mano si hay una excepción).');
          return;
        }
        n = await moverEtapa(x, 'entrevista', yo);
        ctx.toast(`${x.nombre} agendó: pasa a Entrevista.`);
        break;
      case 'entrevista':
      case 'situacional':
        if (faltaDgi(x)) {
          ctx.toast('Falta el comprobante DGI de la unipersonal.');
          return;
        }
        n = await moverEtapa(x, x.etapa === 'entrevista' ? 'situacional' : 'ultimos', yo, { mail: ETAPA[x.etapa].mailTipo });
        ctx.toast(`${x.nombre} pasa a ${ETAPA[n.etapa].t}. Mail anotado: ${ETAPA[x.etapa].mail}.`);
        break;
      case 'ultimos':
        if (!x.info_plataforma_at || !x.especializaciones_at) {
          ctx.toast('Faltan formularios: no puede pasar a Términos y condiciones todavía.');
          return;
        }
        n = await moverEtapa(x, 'tyc', yo, { mail: 'tyc', extra: { tyc_enviado_at: ahora() } });
        ctx.toast(`${x.nombre} pasa a Términos y condiciones. Mail anotado: ${ETAPA.ultimos.mail}.`);
        break;
      case 'tyc':
        n = await moverEtapa(x, 'activar', yo);
        ctx.toast(`${x.nombre} pasa a Activar perfil.`);
        break;
      case 'activar':
        return perfilActivado(x, ctx);
      default:
        return;
    }
    ctx.setProc(n);
    ctx.cerrarFicha();
    await ctx.recargarProcesos();
  });
}

/** "Perfil activado": manda Comienza, tilda Links enviados y pasa a Comenzó. */
export function perfilActivado(x: Proc, ctx: Ctx) {
  return correr(ctx, async (yo) => {
    const t = ahora();
    const n = await moverEtapa(x, 'comenzo', yo, { mail: 'comienza', extra: { perfil_activado_at: t, links_enviados_at: t } });
    ctx.setProc(n);
    ctx.toast(`${x.nombre}: perfil activado. Sale "Comienza la experiencia Tu Terapia", se tilda Links enviados y pasa a Comenzó.`);
    ctx.cerrarFicha();
    await ctx.recargarProcesos();
  });
}

/** UY: "Llegó el comprobante" → Agendá tu meet en el mismo hilo y pasa a Link de agenda. */
export function llegoComprobante(x: Proc, ctx: Ctx, link?: string) {
  return correr(ctx, async (yo) => {
    const extra: Partial<Proc> = { dgi_recibido_at: ahora(), ...(link?.trim() ? { dgi_link: link.trim() } : {}) };
    if (x.etapa === 'propuesta') {
      const n = await moverEtapa(x, 'agenda', yo, { mail: 'agenda_uy', extra });
      ctx.setProc(n);
      ctx.toast(`Comprobante DGI recibido. Sale "Agendá tu meet · especial Uruguay" desde ${CASILLA.UY} con la agenda de ${x.recruiter}. Pasa a "Link de agenda".`);
      ctx.cerrarFicha();
    } else {
      // Ya estaba más adelante (movida a mano por excepción): solo se registra.
      ctx.setProc(await actualizar(x, extra, yo));
      ctx.toast('Comprobante DGI registrado.');
    }
    await ctx.recargarProcesos();
  });
}

export function noAvanza(x: Proc, motivo: string, ctx: Ctx, sinMail = false) {
  return correr(ctx, async (yo) => {
    if (!motivo) {
      ctx.abrirFicha(x.id, true);
      return;
    }
    const corresponde = mailNoAvanza(x.etapa, motivo);
    const mail = sinMail ? null : corresponde;
    const salirDesde = mail === 'devolucion' || mail === 'devolucion_junior' ? horaDevolucion() : null;
    const n = await moverEtapa(x, 'no_avanza', yo, {
      motivo: sinMail && corresponde ? `${motivo} · sin mail` : motivo,
      extra: { motivo_no_avanza: motivo, salio_en: x.etapa },
      mail,
      salirDesde,
    });
    ctx.setProc(n);
    ctx.toast(
      `${x.nombre}: No avanza (${motivo}). ${
        !mail
          ? 'No sale ningún mail.'
          : salirDesde
            ? `"${TEXTO_MAIL[mail]}" sale ${fecha(salirDesde.toISOString(), true)}; hasta entonces se puede frenar en la ficha.`
            : `Mail anotado: "${TEXTO_MAIL[mail]}".`
      }`,
    );
    ctx.cerrarFicha();
    await ctx.recargarProcesos();
  });
}

/** Excepciones: cualquier etapa, sin mails (spec: "Mover a mano"). */
export function moverAMano(x: Proc, a: EtapaK, ctx: Ctx) {
  return correr(ctx, async (yo) => {
    // Si vuelve antes de Comenzó, el perfil deja de estar activado: así el botón
    // "Perfil activado" vuelve a funcionar (y vuelve a mandar Comienza la experiencia).
    const reabre = x.perfil_activado_at && ['propuesta', 'agenda', 'entrevista', 'situacional', 'ultimos', 'tyc', 'activar'].includes(a);
    const extra = reabre ? { perfil_activado_at: null, links_enviados_at: null } : undefined;
    const n = await moverEtapa(x, a, yo, { motivo: 'A mano', extra });
    ctx.setProc(n);
    ctx.toast(`${x.nombre} movida a mano a ${ETAPA[a].t}. No sale ningún mail.`);
    ctx.cerrarFicha();
    await ctx.recargarProcesos();
  });
}

type CampoFecha =
  | 'situacional_at'
  | 'info_plataforma_at'
  | 'especializaciones_at'
  | 'contrato_enviado_at'
  | 'tyc_firmado_at'
  | 'wpp_caro_at'
  | 'wpp_orne_at';

/** Tildes dentro de la etapa (hoy a mano; varios se van a marcar solos). */
// Los que se tildan solos cuando llega el formulario. Se destildaban sin querer
// al apretarlos para abrir la respuesta: ahora, si hay respuesta, pregunta.
const DE_FORM: Partial<Record<CampoFecha, 'situacional_url' | 'info_plataforma_url' | 'especializaciones_url'>> = {
  situacional_at: 'situacional_url',
  info_plataforma_at: 'info_plataforma_url',
  especializaciones_at: 'especializaciones_url',
};

export function tildar(x: Proc, campo: CampoFecha, ctx: Ctx) {
  const url = DE_FORM[campo];
  if (url && x[campo] && x[url] && !window.confirm(`${x.nombre} ya respondió este formulario. ¿Destildarlo igual? Para verlo, usá el link "Ver".`)) return;
  return correr(ctx, async (yo) => {
    ctx.setProc(await actualizar(x, { [campo]: x[campo] ? null : ahora() } as Partial<Proc>, yo));
  });
}

export function guardarCampos(x: Proc, cambios: Partial<Proc>, ctx: Ctx, aviso?: string) {
  return correr(ctx, async (yo) => {
    ctx.setProc(await actualizar(x, cambios, yo));
    if (aviso) ctx.toast(aviso);
  });
}

export const siguienteEtapa = (k: EtapaK): EtapaK | null => {
  const i = ORDEN.indexOf(k);
  const s = ORDEN[i + 1];
  return s && s !== 'no_avanza' && k !== 'comenzo' ? s : null;
};
