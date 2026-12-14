import { inflateSync } from 'zlib';

/**
 * Lectura de la constancia de T&C firmada en DocuSign
 * (docs/reclutamiento-tablero.md, "Firma de T&C").
 *
 * DocuSign dibuja lo que escribió la persona en una capa aparte del PDF (un
 * Form XObject con la fuente "Tall_F"), con la posición de cada valor. El
 * texto plano del PDF sale en otro orden que las etiquetas de la tabla (pasó
 * con la de prueba: el DNI aparecía al final), así que se lee por posición:
 * cada fila de la tabla de la plantilla está a una altura fija.
 *
 * Si cambia la plantilla, hay que volver a medir las alturas: con una
 * plantilla distinta los valores no caen en ninguna fila y la lectura falla
 * (no adivina).
 */

export type Pais = 'AR' | 'UY';
export type Campo =
  | 'nombre'
  | 'dni'
  | 'cuit'
  | 'condicion_fiscal'
  | 'matricula_nacional'
  | 'matricula_provincial'
  | 'ci'
  | 'rut'
  | 'caja'
  | 'domicilio'
  | 'correo'
  | 'telefono';

// Altura (y, en puntos desde abajo) de cada fila de "Datos del Profesional",
// medida en constancias firmadas de cada plantilla (v1.0, 12/11/2026).
const FILAS: Record<Pais, [Campo, number][]> = {
  AR: [
    ['nombre', 456.8],
    ['dni', 432.8],
    ['cuit', 411.2],
    ['condicion_fiscal', 383.8],
    ['matricula_nacional', 348.8],
    ['matricula_provincial', 327.2],
    ['domicilio', 299.8],
    ['correo', 267.2],
    ['telefono', 244.1],
  ],
  UY: [
    ['nombre', 459.2],
    ['ci', 433.7],
    ['rut', 409.7],
    ['caja', 388.1],
    ['domicilio', 366.1],
    ['correo', 343.0],
    ['telefono', 319.0],
  ],
};
// Las filas están a 21 puntos o más una de otra.
const TOLERANCIA = 8;
// Columna "Completar": los valores arrancan cerca de x=295-320.
const X_MIN = 250;
const X_MAX = 380;

type Texto = { x: number; y: number; t: string };

/** Las capas de DocuSign del PDF: una por página que tiene campos completados. */
function capas(pdf: Buffer): string[] {
  const s = pdf.toString('latin1');
  const out: string[] = [];
  const re = /\d+ \d+ obj\s*(<<[\s\S]*?>>)\s*stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const dict = m[1];
    if (!dict.includes('/Subtype/Form') || !dict.includes('Tall_F')) continue;
    const ini = m.index + m[0].length;
    const fin = s.indexOf('endstream', ini);
    if (fin < 0) continue;
    let crudo = pdf.subarray(ini, fin);
    const largo = /\/Length (\d+)(?!\s+\d+\s+R)/.exec(dict);
    if (largo && Number(largo[1]) <= crudo.length) crudo = crudo.subarray(0, Number(largo[1]));
    try {
      out.push((dict.includes('FlateDecode') ? inflateSync(crudo) : crudo).toString('latin1'));
    } catch {
      // Un stream que no se puede abrir no es de los que buscamos.
    }
  }
  return out;
}

/**
 * Textos de una capa con su posición. Las capas de DocuSign solo usan
 * traslaciones (cm 1 0 0 1 x y) y q/Q para guardar y recuperar la posición.
 */
function textos(capa: string): Texto[] {
  const pila: [number, number][] = [];
  let x = 0;
  let y = 0;
  const out: Texto[] = [];
  const re = /(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) cm|\bq\b|\bQ\b|\[([^\]]*)\]\s*TJ/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(capa))) {
    if (m[0].endsWith('cm')) {
      x += Number(m[5]);
      y += Number(m[6]);
    } else if (m[0] === 'q') pila.push([x, y]);
    else if (m[0] === 'Q') [x, y] = pila.pop() ?? [0, 0];
    else {
      const hex = Array.from(m[7].matchAll(/<([0-9a-fA-F]*)>/g), (h) => h[1]).join('');
      const b = Buffer.from(hex, 'hex');
      // UTF-16 big endian: se da vuelta cada par para leerlo como utf16le.
      for (let i = 0; i + 1 < b.length; i += 2) [b[i], b[i + 1]] = [b[i + 1], b[i]];
      out.push({ x, y, t: b.toString('utf16le').trim() });
    }
  }
  return out;
}

export type Leida = { ok: true; datos: Partial<Record<Campo, string>> } | { ok: false; error: string };

export function leerConstancia(pdf: Buffer, pais: Pais): Leida {
  const filas = FILAS[pais];
  const [, yNombre] = filas[0];
  // La capa de la página de datos es la que tiene algo en la fila del nombre.
  const enColumna = (t: Texto) => t.x >= X_MIN && t.x <= X_MAX;
  const capa = capas(pdf)
    .map(textos)
    .find((ts) => ts.some((t) => enColumna(t) && Math.abs(t.y - yNombre) <= TOLERANCIA));
  if (!capa) return { ok: false, error: 'No encontré los datos completados (¿cambió la plantilla?)' };

  const datos: Partial<Record<Campo, string>> = {};
  for (const t of capa) {
    if (!enColumna(t) || !t.t) continue;
    const fila = filas.find(([, y]) => Math.abs(t.y - y) <= TOLERANCIA);
    if (!fila) continue;
    const [campo] = fila;
    datos[campo] = datos[campo] ? `${datos[campo]} ${t.t}` : t.t;
  }
  return { ok: true, datos };
}

/* ===================== Comparación ===================== */

export type Estado = 'ok' | 'distinto' | 'vacio' | 'sin_dato';
export type Control = { campo: string; estado: Estado };

function norm(s: string | null | undefined): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9@._\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
const digitos = (s: string | null | undefined) => String(s ?? '').replace(/\D/g, '');

/** Mismo nombre si todas las palabras del más corto están en el otro (con 2 o más). */
export function mismoNombre(a: string | null | undefined, b: string | null | undefined): boolean {
  const pa = norm(a).split(' ').filter((w) => w.length > 1);
  const pb = norm(b).split(' ').filter((w) => w.length > 1);
  if (!pa.length || !pb.length) return false;
  const [corto, largo] = pa.length <= pb.length ? [pa, new Set(pb)] : [pb, new Set(pa)];
  // Con una sola palabra no alcanza para decir que es la misma persona.
  return corto.length >= 2 && corto.every((w) => largo.has(w));
}

/**
 * Compara lo que firmó con lo que la Matrix ya sabe de la persona (form de
 * requisitos y proceso). Devuelve solo si coincide o no: los datos no se guardan.
 * Matrícula, domicilio, teléfono, condición fiscal y caja no tienen con qué
 * compararse en la Matrix: esos los sigue mirando Talent.
 */
export function comparar(
  pais: Pais,
  d: Partial<Record<Campo, string>>,
  conocido: { nombre: string | null; emails: string[]; cuit: string | null },
): Control[] {
  const out: Control[] = [];
  const cmp = (campo: string, valor: string | undefined, contra: string | null | undefined, igual: (a: string, b: string) => boolean) => {
    if (!valor) out.push({ campo, estado: 'vacio' });
    else if (!contra) out.push({ campo, estado: 'sin_dato' });
    else out.push({ campo, estado: igual(valor, contra) ? 'ok' : 'distinto' });
  };
  cmp('Nombre', d.nombre, conocido.nombre, mismoNombre);

  const mails = conocido.emails.map(norm).filter(Boolean);
  if (!d.correo) out.push({ campo: 'Mail', estado: 'vacio' });
  else if (!mails.length) out.push({ campo: 'Mail', estado: 'sin_dato' });
  else out.push({ campo: 'Mail', estado: mails.includes(norm(d.correo).replace(/\s/g, '')) ? 'ok' : 'distinto' });

  const doc = pais === 'AR' ? d.cuit : d.rut;
  cmp(pais === 'AR' ? 'CUIT' : 'RUT', doc, conocido.cuit, (a, b) => digitos(a) !== '' && digitos(a) === digitos(b));

  // En Argentina el CUIT lleva el DNI adentro (XX-DNI-X): se chequea uno contra el otro.
  if (pais === 'AR') {
    const cuit = digitos(d.cuit);
    if (!d.dni) out.push({ campo: 'DNI', estado: 'vacio' });
    else if (cuit.length !== 11) out.push({ campo: 'DNI', estado: 'sin_dato' });
    else out.push({ campo: 'DNI', estado: digitos(d.dni).padStart(8, '0') === cuit.slice(2, 10) ? 'ok' : 'distinto' });
  }
  return out;
}

/** El nombre que DocuSign pone en el asunto ("… – Nombre Apellido"), si está. */
export function nombreDelAsunto(asunto: string): string | null {
  // Guion con espacios: un apellido compuesto ("Pérez-Díaz") no lo corta.
  const m = /\s[–-]\s+(.+)$/.exec(asunto.replace(/^(fwd?|rv|re):\s*/i, ''));
  const n = m?.[1]?.trim();
  // Si el asunto no trae el nombre, termina en "profesionales".
  return n && !/profesionales$/i.test(n) ? n : null;
}
