'use client';

import { useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { TEXTO_HISTORIAL, TEXTO_MOTIVO_BAJA, docFiscal, type Cruce, type Postulacion } from '@/lib/reclutamiento';
import { MIN, drivePreview, esLink, fecha, primerLink } from './datos';

// Las respuestas largas (disponibilidad, CV, video…) se traen al abrir: con
// todas las postulaciones juntas la carga de la solapa se hace pesada. Se
// guardan acá para no volver a pedirlas al ir y volver con J / K.
const cache = new Map<string, Record<string, string>>();

export function useRespuestas(id: string | null) {
  const [r, setR] = useState<Record<string, string> | null>(cache.get(id ?? '') ?? null);
  useEffect(() => {
    let vivo = true;
    if (!id) {
      setR({});
      return;
    }
    if (cache.has(id)) {
      setR(cache.get(id)!);
      return;
    }
    setR(null);
    (async () => {
      const { data } = await getSupabase().from('postulaciones').select('respuestas').eq('id', id).maybeSingle();
      const resp = ((data as { respuestas?: Record<string, string> } | null)?.respuestas) ?? {};
      cache.set(id, resp);
      if (vivo) setR(resp);
    })();
    return () => {
      vivo = false;
    };
  }, [id]);
  return r;
}

/** Historial en Tu Terapia, en una línea, para la caja de la ficha. */
export function textoHistorial(c: Cruce): { txt: string; por: string; rojo: boolean } | null {
  if (c.entroDespues) return null;
  if (c.ter) {
    const partes = [`${TEXTO_HISTORIAL[c.historial]}: ${c.ter.nombre} (#${c.ter.id}, alta ${fecha(c.ter.inicio)}${c.ter.activo ? '' : `, baja ${fecha(c.ter.fecha_baja)}`}).`];
    if (c.motivoBaja) partes.push(`${TEXTO_MOTIVO_BAJA[c.motivoBaja]}.`);
    if (c.notaBaja) partes.push(c.notaBaja);
    if (c.multaPendiente) partes.push(`Multa pendiente: ${c.multaPendiente.moneda} ${c.multaPendiente.monto}.`);
    if (c.fantasmeos) partes.push(`Fantasmeado ${c.fantasmeos === 1 ? 'una vez' : `${c.fantasmeos} veces`}.`);
    return { txt: partes.join(' '), por: c.coincide === 'mail' ? 'mail' : 'nombre (puede ser otra persona)', rojo: c.historial === 'baja_nuestra' };
  }
  if (c.bajaHist) {
    const b = c.bajaHist;
    const quien = b.quien === 'nuestra' ? 'la desvinculamos nosotros' : b.quien === 'propia' ? 'se fue por su cuenta' : b.quien === 'ambos' ? 'de común acuerdo' : '';
    return {
      txt: `Baja ${b.fecha ? fecha(b.fecha) : b.anio ?? 'sin fecha'}${quien ? ` · ${quien}` : ''}.${b.motivo ? ` ${b.motivo}` : ''}`,
      por: c.bajaHistPor === 'cuit' ? 'CUIT/RUT' : c.bajaHistPor === 'mail' ? 'mail' : 'nombre (puede ser otra persona)',
      rojo: b.quien === 'nuestra',
    };
  }
  if (c.perfilPrevio) {
    return {
      txt: `Tuvo perfil #${c.perfilPrevio.id} en la plataforma${c.perfilAlta ? ` (alta aprox. ${c.perfilAlta.slice(0, 7)})` : ''} y hoy está inactivo. No hay baja cargada: el motivo hay que preguntarlo.`,
      por: c.perfilPor === 'mail' ? 'mail' : 'nombre (puede ser otra persona)',
      rojo: false,
    };
  }
  if (c.decisionPrevia) {
    return {
      txt: `Ya se postuló (${c.previas.length === 1 ? 'una vez' : `${c.previas.length} veces`}). La vez pasada: ${c.decisionPrevia.decision === 'avanza' ? 'avanzó' : c.decisionPrevia.decision === 'no_avanza' ? 'no avanzó' : 'quedó en espera'} · ${c.decisionPrevia.motivo}.`,
      por: 'mismo mail o CUIT/RUT',
      rojo: false,
    };
  }
  if (c.previas.length) return { txt: `Ya se postuló antes (${fecha(c.previas[0].postulado_at)}).`, por: 'mismo mail o CUIT/RUT', rojo: false };
  return null;
}

function Video({ url }: { url: string | undefined }) {
  const [viendo, setViendo] = useState(false);
  useEffect(() => setViendo(false), [url]);
  if (!url || !esLink(url)) {
    return (
      <div className="video sin">
        <span className="sub">{url ? url : 'No subió el video'}</span>
      </div>
    );
  }
  const prev = drivePreview(url);
  // Si no es de Drive no se puede embeber: se abre aparte.
  if (!prev) {
    return (
      <a className="video" href={primerLink(url)} target="_blank" rel="noopener noreferrer" aria-label="Ver video de presentación">
        <span className="play"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4l14 8-14 8z" /></svg></span>
        <div className="bar"><span>Cómo se presentaría en una primera sesión</span><span>↗</span></div>
      </a>
    );
  }
  return (
    <div
      className="video"
      role="button"
      tabIndex={0}
      aria-label="Ver video de presentación"
      onClick={() => setViendo(true)}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setViendo(true)}
    >
      {viendo ? (
        <iframe src={prev} allow="autoplay; fullscreen" title="Video de presentación" />
      ) : (
        <>
          <span className="play"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4l14 8-14 8z" /></svg></span>
          <div className="bar"><span>Cómo se presentaría en una primera sesión</span><span>Drive</span></div>
        </>
      )}
    </div>
  );
}

export function BloquePostulacion({ p, c }: { p: Postulacion; c: Cruce | undefined }) {
  const r = useRespuestas(p.id);
  const h = c ? textoHistorial(c) : null;
  const vals = [p.titulo, p.proceso_personal, p.experiencia_clinica, p.supervision, p.diez_horas];
  const claves = ['Título', 'Proceso personal', 'Experiencia clínica', 'Supervisión', '10 horas'];
  const fiscal = docFiscal(p);
  return (
    <div className="f-body">
      <div>
        {r === null ? <div className="video sin"><span className="sub">Cargando…</span></div> : <Video url={r.video} />}
        <div className="links">
          {r &&
            (['cv', 'linkedin'] as const)
              .filter((k) => r[k] && esLink(r[k]))
              .map((k) => (
                <a key={k} className="btn" href={primerLink(r[k])} target="_blank" rel="noopener noreferrer">
                  {k === 'cv' ? 'CV' : 'LinkedIn'} ↗
                </a>
              ))}
        </div>
        {h && (
          <div className="bloque" style={{ marginTop: 14 }}>
            <span className="lbl">Historial en Tu Terapia</span>
            <div className={`hist ${h.rojo ? 'r' : ''}`}>
              {h.txt}
              <div className="sub" style={{ marginTop: 3 }}>Coincide por {h.por}</div>
            </div>
          </div>
        )}
      </div>
      <div>
        <div className="bloque">
          <span className="lbl">Mínimos</span>
          <div className="minimos">
            {MIN.map((m, i) => {
              const falta = c?.minimosQueFaltan.includes(claves[i]);
              const vacio = !String(vals[i] ?? '').trim();
              return (
                <div key={m}>
                  <span>{m}</span>
                  {falta ? <span className="no">No</span> : vacio ? <span className="na">Sin responder</span> : <span className="ok">Sí</span>}
                </div>
              );
            })}
            {(p.pais === 'AR' || p.pais === 'UY') && (
              <div>
                <span>{p.pais === 'UY' ? 'Unipersonal (RUT)' : 'Monotributo (CUIT)'}</span>
                {fiscal.ok ? (
                  <span className="ok">Sí</span>
                ) : fiscal.ok === null ? (
                  <span className="na">Sin responder</span>
                ) : (
                  // Lo que escribió, tal cual: "no tengo", "en trámite" o el DNI en vez del número.
                  <span className="no" title={`No es un ${p.pais === 'UY' ? 'RUT (12 dígitos)' : 'CUIT (11 dígitos)'}`} style={{ textAlign: 'right' }}>
                    {/\d/.test(fiscal.txt) && fiscal.txt.replace(/\D/g, '').length >= 6 ? `No es ${p.pais === 'UY' ? 'RUT' : 'CUIT'}: ${fiscal.txt}` : fiscal.txt.length > 60 ? `${fiscal.txt.slice(0, 60)}…` : fiscal.txt}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="bloque">
          <span className="lbl">Respuestas</span>
          {r === null ? (
            <div className="sub">Cargando…</div>
          ) : (
            <dl className="resp">
              {(
                [
                  ['disponibilidad', 'Días y horas'],
                  ['modalidad', 'Modalidad'],
                  ['zona', 'Ubicación'],
                  ['consultorio', 'Consultorio'],
                  ['formacion', 'Formación'],
                  ['como_se_entero', 'Cómo se enteró'],
                  ['comentarios', 'Comentarios'],
                ] as const
              )
                .filter(([k]) => r[k])
                .map(([k, t]) => (
                  <div key={k}>
                    <dt>{t}</dt>
                    <dd>{r[k]}</dd>
                  </div>
                ))}
            </dl>
          )}
        </div>
      </div>
    </div>
  );
}
