/***********************************************************************
 * MAILS DE RECLUTAMIENTO — cola de la Matrix → casilla talent@
 *
 * Copia de lo que corre en cada casilla de Talent: el mismo archivo se pega
 * en talent@tuterapia.com.ar (PAIS = 'AR') y en talent@tuterapia.com.uy
 * (PAIS = 'UY'). Si se cambia allá, actualizar acá, y al revés.
 *
 * La Matrix (solapa Reclutamiento) no manda mails: anota cada mail pendiente
 * en una cola. Este script la pasa a buscar cada minuto, manda cada mail desde
 * la casilla del país, en el mismo hilo que el anterior, y le avisa a la
 * Matrix que salió (con el hilo) o por qué no. Así, si el script se cae, los
 * mails esperan en la cola y no se pierden.
 *
 * Textos: los del código de Talent (Codigo_AR_final) y la propuesta de Uruguay
 * aprobada. Diseño: el de los mails que Talent manda hoy desde Gmail (propuesta
 * de Uruguay y T&C de Argentina). No cambiar la redacción sin pasar por Talent.
 *
 * PUESTA EN MARCHA (una vez por casilla):
 *   1. Entrar con la cuenta talent@ del país, crear un proyecto de Apps Script
 *      y pegar este archivo entero en Código.gs.
 *   2. Poner PAIS = 'AR' o 'UY' acá abajo.
 *   3. Completar DESTINO_PRUEBA (la dirección adonde llegan las pruebas).
 *   4. Servicios (+) → agregar "Gmail API" con el identificador Gmail. Sin
 *      eso los mails salen igual, pero no pueden ir en el mismo hilo.
 *   5. Correr chequearConfig() y leer el registro: tiene que decir que no
 *      queda ningún COMPLETAR para este país y que la Matrix responde.
 *   6. Correr activar(). La primera vez Google pide autorizar: aceptar con la
 *      cuenta talent@ del país.
 *   Para frenarlo: desactivar().
 *   Para ver los diseños sin pasar por la cola: verMailsDePrueba().
 *
 * MODO_PRUEBA queda en true hasta que Caro diga lo contrario. Mientras esté
 * prendido, ningún mail le llega a una persona real: todo va a DESTINO_PRUEBA.
 ***********************************************************************/


/*** CONFIG — lo único que se toca ***/

const PAIS = 'AR';  // 'AR' en talent@tuterapia.com.ar · 'UY' en talent@tuterapia.com.uy

// Doble seguro a propósito: la Matrix también marca cada mail con modo_prueba,
// pero si allá algo falla, esta constante sola alcanza para que ningún mail
// salga a una persona real.
const MODO_PRUEBA = true;

// Lo completa Caro el lunes. Vacío y en prueba, no sale nada (mejor un error
// visible en la ficha que un mail de prueba que no le llega a nadie).
const DESTINO_PRUEBA = '';

// Durante la prueba en el preview de Vercel puede apuntar a la URL del preview.
const API = 'https://tuterapia-rrhh-dashboard.vercel.app/api/talent/reclu-mails';
// Las respuestas de los postulantes van a otro endpoint de la misma Matrix.
const API_RESPUESTAS = API.replace('/reclu-mails', '/reclu-respuestas');
// Cada cuánto se miran los hilos buscando respuestas. La cola va cada minuto;
// esto lee Gmail hilo por hilo y no hace falta tan seguido.
const MINUTOS_RESPUESTAS = 5;

// Formularios de Últimos pasos. Los lee talent@tuterapia.com.uy (los dos Info
// Plataforma y Especializaciones, que es uno solo para los dos países); en
// talent@.ar no se revisan. Solo salen mail, nombre y hora de cada respuesta:
// Info Plataforma tiene datos bancarios y no se leen.
const API_FORMULARIOS = API.replace('/reclu-mails', '/reclu-formularios');
const CUENTA_FORMULARIOS = 'talent@tuterapia.com.uy';
const FORMULARIOS = [
  { form: 'info_plataforma', id: '1s4LrMq2swK0AgubC7aoZq33F71SWPmBFMGmZ776LdwI' }, // Info Plataforma | Uruguay
  { form: 'info_plataforma', id: '1WJlyxvAB_7KbiKIifyg8pAsDB_56R-EWtyZoHKDmH90' }, // Info Plataforma | Argentina
  // De este se lee la planilla de respuestas: talent@.uy no tiene acceso al
  // formulario, solo a la planilla. Se leen tres columnas: hora, nombre y mail.
  { form: 'especializaciones', planilla: '1uNF6zqxYbrTgqn3cq9T-8etAzWujMqSO6YPQRyxgBN4', hoja: 'Respuestas de formulario 1' },
];

// Hoja de respuestas vinculada al formulario, para el link "Ver respuesta".
// Si no tiene planilla o no se puede abrir, las respuestas van sin link.
function hojaDeRespuestas(form) {
  try {
    if (form.getDestinationType() !== FormApp.DestinationType.SPREADSHEET) return null;
    const ss = SpreadsheetApp.openById(form.getDestinationId());
    // getFormUrl puede venir con el id de edición o con el publicado (/d/e/...):
    // se acepta cualquiera de los dos, y si hay una sola hoja de formulario, esa.
    const ids = [form.getId(), (form.getPublishedUrl().match(/\/d\/e\/([^/]+)/) || [])[1]].filter(Boolean);
    const deForm = ss.getSheets().filter(h => h.getFormUrl());
    const hoja = deForm.find(h => ids.some(id => h.getFormUrl().indexOf(id) >= 0)) || (deForm.length === 1 ? deForm[0] : null);
    return hoja ? { planilla: ss.getId(), hoja: hoja } : null;
  } catch (e) {
    Logger.log('Sin planilla de respuestas para "' + form.getTitle() + '": ' + e);
    return null;
  }
}

// Fila de cada hora (al segundo) en la columna de marca temporal. Se busca por
// hora y no por orden: si alguien borró respuestas del formulario, el orden ya
// no coincide con la planilla.
function filasPorHora(hoja) {
  const n = hoja.getLastRow() - 1;
  const filas = {};
  if (n < 1) return filas;
  hoja.getRange(2, 1, n, 1).getValues().forEach((v, i) => {
    if (v[0] instanceof Date) filas[Math.floor(v[0].getTime() / 1000)] = i + 2;
  });
  return filas;
}

// [{email, nombre, enviado_at, planilla?, gid?, fila?}] de las respuestas posteriores a `desde`.
function respuestasDesde(f, desde) {
  if (f.id) {
    const form = FormApp.openById(f.id);
    const resps = form.getResponses(desde);
    const destino = resps.length ? hojaDeRespuestas(form) : null;
    const filas = destino ? filasPorHora(destino.hoja) : {};
    return resps.map(r => {
      let email = r.getRespondentEmail() || '';
      let nombre = '';
      r.getItemResponses().forEach(i => {
        const t = i.getItem().getTitle();
        if (!email && /e-?mail|correo/i.test(t)) email = String(i.getResponse() || '').trim();
        else if (!nombre && /nombre/i.test(t)) nombre = String(i.getResponse() || '').trim();
      });
      const item = { email: email, nombre: nombre, enviado_at: r.getTimestamp().toISOString() };
      const fila = filas[Math.floor(r.getTimestamp().getTime() / 1000)];
      if (destino && fila) {
        item.planilla = destino.planilla;
        item.gid = destino.hoja.getSheetId();
        item.fila = fila;
      }
      return item;
    });
  }
  const hoja = SpreadsheetApp.openById(f.planilla).getSheetByName(f.hoja);
  const n = hoja.getLastRow() - 1;
  if (n < 1) return [];
  const titulos = hoja.getRange(1, 1, 1, hoja.getLastColumn()).getValues()[0].map(String);
  const col = re => titulos.findIndex(t => re.test(t)) + 1;
  const cHora = col(/marca temporal|timestamp/i), cNombre = col(/nombre/i), cMail = col(/correo|e-?mail/i);
  if (!cHora || !cMail) throw new Error('La planilla "' + f.hoja + '" no tiene las columnas de hora y mail.');
  const leer = c => (c ? hoja.getRange(2, c, n, 1).getValues().map(x => x[0]) : []);
  const horas = leer(cHora), nombres = leer(cNombre), mails = leer(cMail);
  const lista = [];
  const gid = hoja.getSheetId();
  horas.forEach((h, i) => {
    if (!(h instanceof Date) || h <= desde) return;
    lista.push({ email: String(mails[i] || '').trim(), nombre: String(nombres[i] || '').trim(), enviado_at: h.toISOString(), planilla: f.planilla, gid: gid, fila: i + 2 });
  });
  return lista;
}

function tituloFormulario(f) {
  return f.id ? FormApp.openById(f.id).getTitle() : SpreadsheetApp.openById(f.planilla).getName();
}

const NOMBRE_REMITENTE = "Tu Terapia";

const ASUNTO_PROPUESTA = "Propuesta Tu Terapia";
// "Agendá tu meet" va como respuesta a la propuesta. Si el hilo no aparece,
// sale nuevo con el mismo asunto para que la persona lo reconozca.
const ASUNTO_AGENDA_UY = ASUNTO_PROPUESTA;
const ASUNTO_PROXIMOS = "Próximo paso en el proceso de selección - Tu Terapia";
const ASUNTO_ULTIMOS = "Últimos pasos para formar parte de Tu Terapia";
// Mismo asunto que el mail de T&C que manda Talent hoy (con guion largo "–").
const ASUNTO_CONTRATO = "Términos y condiciones – Tu Terapia";
const ASUNTO_COMIENZA = "Comienza la experiencia Tu Terapia";
const ASUNTO_DEVOLUCION = "Devolución del Proceso Tu Terapia";
// Cierres por motivo (no es una evaluación): textos aprobados por Caro el 17/12/2026.
const ASUNTO_CIERRE = "Cierre del Proceso Tu Terapia";

// Agenda de cada recruiter: la propuesta de AR y "Agendá tu meet" de UY
// llevan el link de quien eligieron en la bandeja.
const AGENDA = {
  Orne: 'https://calendar.app.google/n9pTepBgyzRw46zL6',
  Belu: 'https://calendar.google.com/calendar/u/0/appointments/schedules/AcZssZ2_gI2NJ3PMSDhaX4f_xk9orgDsM8IcRK630nYjJaHVudfRbtmBwEvU8lCLsS0LFbE5xFGf-PpN',
};

// Lo que cambia entre países en los mails que comparten texto. Lo que dice
// 'COMPLETAR' todavía no lo sabemos: chequearConfig() lo lista y procesarCola()
// se niega a mandar un mail que lo contenga, para que nunca le llegue a nadie.
const CONF = {
  AR: {
    paisNombre: 'Argentina',
    // Va en el pie de todos los mails.
    dominio: 'tuterapia.com.ar',
    linkSituacional: 'https://docs.google.com/forms/d/e/1FAIpQLSepRQEVlrL5OkDtQVBUQ9J3DKximTFp2q4vWd7X_NI5eQkzkA/viewform',
    linkForm1Perfil: 'https://docs.google.com/forms/d/e/1FAIpQLSeXD_Fh6bgaeHUGkWLNajTwbrw8fQrSXD6aSfTSjdmhleHctA/viewform',
    linkForm2Especialidades: 'https://docs.google.com/forms/d/e/1FAIpQLScdK2ItV6VLN8k9LeHc6J9-v2yh4o5ceunabIZHnmCAz1Q86w/viewform',
    wppPais: 'https://chat.whatsapp.com/CivMY7vea8Q2OBhcdqH1L0',
    wppComunic: 'https://chat.whatsapp.com/Jd9fYAdOvlL3Mn3uWDiaA2',
    asistente: 'https://chatbotpsic.vercel.app/',
    // Aviso del mail de T&C: la matrícula nacional/provincial es de Argentina.
    notaMatricula: 'En caso de tener únicamente matrícula nacional o provincial, completá <b>ambos espacios</b> en el documento con la misma matrícula.',
  },
  UY: {
    paisNombre: 'Uruguay',
    dominio: 'tuterapia.com.uy',
    // Situacional y Especializaciones son un solo form para los dos países
    // (las respuestas tienen columna País), por eso van los mismos links que AR.
    linkSituacional: 'https://docs.google.com/forms/d/e/1FAIpQLSepRQEVlrL5OkDtQVBUQ9J3DKximTFp2q4vWd7X_NI5eQkzkA/viewform',
    // El form 1 (datos del perfil) es uno por país.
    linkForm1Perfil: 'https://forms.gle/H2AQSgBeUHaUE6xf6',
    linkForm2Especialidades: 'https://docs.google.com/forms/d/e/1FAIpQLScdK2ItV6VLN8k9LeHc6J9-v2yh4o5ceunabIZHnmCAz1Q86w/viewform',
    wppPais: 'https://chat.whatsapp.com/E0XYEKS7Tig6OpbSRzZEI9',
    // El de comunicaciones es uno solo para Uruguay y Argentina.
    wppComunic: 'https://chat.whatsapp.com/Jd9fYAdOvlL3Mn3uWDiaA2',
    asistente: 'https://chatbotpsic.vercel.app/',
    // La nota de matrícula nacional/provincial es solo de Argentina.
    notaMatricula: '',
  },
};


/* ===================== FUNCIONES PARA CORRER A MANO ===================== */

function activar() {
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === 'procesarCola') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('procesarCola').timeBased().everyMinutes(1).create();
  Logger.log('Activado: revisa la cola cada minuto (' + PAIS + (MODO_PRUEBA ? ', MODO PRUEBA' : '') + ').');
  procesarCola();
}

function desactivar() {
  let n = 0;
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === 'procesarCola') { ScriptApp.deleteTrigger(t); n++; }
  });
  Logger.log('Desactivado (' + n + ' disparador/es borrado/s). Los mails pendientes esperan en la cola.');
}

function chequearConfig() {
  Logger.log('PAIS = ' + PAIS + ' · MODO_PRUEBA = ' + MODO_PRUEBA + ' · casilla: ' + Session.getEffectiveUser().getEmail());
  if (!CONF[PAIS]) { Logger.log('PAIS tiene que ser AR o UY.'); return; }
  if (!DESTINO_PRUEBA) Logger.log('FALTA DESTINO_PRUEBA: en modo prueba no va a salir ningún mail.');
  Logger.log(gmailAvanzadoDisponible()
    ? 'Gmail API agregada: los mails van en el mismo hilo.'
    : 'FALTA agregar el servicio "Gmail API" (Servicios +): sin eso cada mail sale en un hilo nuevo.');

  let pendientes = 0;
  Object.keys(CONF).forEach(p => {
    Object.keys(CONF[p]).forEach(k => {
      if (String(CONF[p][k]).indexOf('COMPLETAR') !== -1) {
        Logger.log('COMPLETAR ' + p + '.' + k + (p === PAIS ? '   <- este país' : ''));
        if (p === PAIS) pendientes++;
      }
    });
  });
  tiposDelPais().forEach(tipo => {
    const m = armarMail({ tipo: tipo, nombre: 'Prueba', recruiter: 'Orne' });
    if (m.error) Logger.log('No se podría mandar "' + tipo + '": ' + m.error);
  });
  Logger.log(pendientes ? pendientes + ' COMPLETAR para ' + PAIS + ': esos mails no van a salir.' : 'Ningún COMPLETAR para ' + PAIS + '.');

  try {
    Session.getActiveUser().getEmail();
    const r = UrlFetchApp.fetch(API + '?pais=' + PAIS, {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true,
    });
    Logger.log('Matrix: HTTP ' + r.getResponseCode() + ' · ' + r.getContentText().slice(0, 300));
  } catch (err) {
    Logger.log('No pude hablar con la Matrix: ' + err.message);
  }
}

// Manda uno de cada mail del país a DESTINO_PRUEBA, sin pasar por la cola, para
// revisar el diseño. Los que tengan COMPLETAR salen igual: van solo a nosotras
// y así se ve qué falta.
function verMailsDePrueba() {
  if (!DESTINO_PRUEBA) { Logger.log('Completá DESTINO_PRUEBA primero.'); return; }
  tiposDelPais().forEach(tipo => {
    const m = armarMail({ tipo: tipo, nombre: 'Valentina Prueba', recruiter: 'Orne' });
    if (!m.html) { Logger.log(tipo + ': ' + m.error); return; }
    enviar(DESTINO_PRUEBA, '[MUESTRA] ' + m.asunto, m.html, null);
    Logger.log('Muestra ' + tipo + ' enviada' + (m.html.indexOf('COMPLETAR') !== -1 ? ' (tiene COMPLETAR)' : '') + '.');
  });
}


/* ===================== COLA ===================== */

// Mails ya mandados en los últimos 2 días (id de la cola → hilo). Si el aviso
// a la Matrix falla después de mandar, la Matrix los vuelve a ofrecer en la
// próxima vuelta: con esto se reporta lo ya mandado en vez de mandarlo dos veces.
const PROP_ENVIADOS = 'enviadosSinConfirmar';

// Lo llama el disparador cada minuto (con un evento como argumento: no se usa).
function procesarCola() {
  const lock = LockService.getScriptLock();
  // Si la vuelta anterior sigue mandando, esta se saltea: dos vueltas a la vez
  // leerían la misma cola y mandarían cada mail dos veces.
  if (!lock.tryLock(5000)) { Logger.log('Hay otra vuelta corriendo.'); return; }
  try {
    Session.getActiveUser().getEmail(); // fuerza el permiso de email que la Matrix usa para reconocer la cuenta
    const props = PropertiesService.getScriptProperties();
    const enviados = JSON.parse(props.getProperty(PROP_ENVIADOS) || '{}');

    // Antes de la cola y con su propio error: si falla, los mails salen igual.
    try { revisarRespuestas(props); } catch (err) { Logger.log('Respuestas ' + PAIS + ': ' + err.message); }
    try { revisarFormularios(props); } catch (err) { Logger.log('Formularios: ' + err.message); }
    try { revisarFirmas(props); } catch (err) { Logger.log('Firmas ' + PAIS + ': ' + err.message); }

    const cola = leerCola();
    if (!cola.length) return;

    const resultados = [];
    cola.forEach(m => {
      if (enviados[m.id]) {
        resultados.push({ id: m.id, ok: true, thread_id: enviados[m.id].hilo || null });
        return;
      }
      try {
        const threadId = procesarUno(m);
        enviados[m.id] = { hilo: threadId || '', ts: Date.now() };
        // Se guarda después de cada mail: si el script se corta a la mitad, lo
        // mandado queda anotado igual.
        props.setProperty(PROP_ENVIADOS, JSON.stringify(enviados));
        resultados.push({ id: m.id, ok: true, thread_id: threadId || null });
      } catch (err) {
        Logger.log('No salió ' + m.id + ' (' + m.tipo + '): ' + err.message);
        resultados.push({ id: m.id, ok: false, error: err.message });
      }
    });
    // Se olvidan a los 2 días: para entonces la Matrix ya los dio por recibidos
    // y no tiene sentido que la propiedad crezca para siempre.
    Object.keys(enviados).forEach(id => {
      if (Date.now() - (enviados[id].ts || 0) > 2 * 24 * 3600 * 1000) delete enviados[id];
    });
    props.setProperty(PROP_ENVIADOS, JSON.stringify(enviados));

    if (resultados.length) {
      avisar(resultados);
      Logger.log('Cola ' + PAIS + ': ' + resultados.filter(r => r.ok).length + ' enviados, ' +
        resultados.filter(r => !r.ok).length + ' con error' + (MODO_PRUEBA ? ' (MODO PRUEBA)' : '') + '.');
    }
  } catch (err) {
    Logger.log('Cola ' + PAIS + ': ' + err.message);
  } finally {
    lock.releaseLock();
  }
}

/* ---------- Respuestas de los postulantes ---------- */

// La Matrix dice qué hilos mirar (los de quienes siguen en proceso). Cada
// mensaje de esos hilos que no salió de esta casilla es una respuesta: se
// avisa con su id, fecha y si trae adjunto, nunca el texto. La Matrix ignora
// lo ya anotado, así que se puede mandar todo en cada vuelta.
const PROP_RESP = 'respuestasUltimaVuelta';

function revisarRespuestas(props) {
  const ultima = Number(props.getProperty(PROP_RESP) || 0);
  if (Date.now() - ultima < MINUTOS_RESPUESTAS * 60 * 1000) return;
  props.setProperty(PROP_RESP, String(Date.now()));

  const hilos = pedir(API_RESPUESTAS + '?pais=' + PAIS).hilos || [];
  if (!hilos.length) return;
  const yo = Session.getEffectiveUser().getEmail().toLowerCase();
  const respuestas = [];
  hilos.forEach(h => {
    let hilo = null;
    try { hilo = GmailApp.getThreadById(h.thread_id); } catch (e) { hilo = null; }
    if (!hilo) return; // borrado o de otra casilla
    hilo.getMessages().forEach(m => {
      if (m.isDraft()) return;
      const de = m.getFrom().toLowerCase();
      // Lo que mandó la casilla (la cola o Talent contestando a mano) no cuenta.
      if (de.indexOf(yo) !== -1) return;
      respuestas.push({
        proceso_id: h.proceso_id,
        thread_id: h.thread_id,
        message_id: m.getId(),
        recibida_at: m.getDate().toISOString(),
        // Sin las imágenes de la firma: solo lo que se adjuntó de verdad.
        con_adjunto: m.getAttachments({ includeInlineImages: false }).length > 0,
        // "No se pudo entregar": el mail de la persona está mal escrito.
        rebote: /mailer-daemon|postmaster/.test(de),
      });
    });
  });
  if (!respuestas.length) return;
  const r = pedir(API_RESPUESTAS, { pais: PAIS, respuestas: respuestas });
  if (r.anotadas) Logger.log('Respuestas ' + PAIS + ': ' + r.anotadas + ' nuevas.');
}

/* ---------- Firma de T&C (DocuSign) ---------- */

// talent@ va con copia en la plantilla de T&C: cuando la persona firma, llega
// "Completado: …" con la constancia. Se le manda a la Matrix, que la lee,
// busca el proceso y compara los datos con el form (no los guarda). El tilde
// "Firmó · datos OK" lo sigue poniendo Talent.
const API_FIRMAS = API.replace('/reclu-mails', '/reclu-firmas');
const PROP_FIRMAS = 'firmasVistas';

function revisarFirmas(props) {
  const ultima = Number(props.getProperty('firmasUltimaVuelta') || 0);
  if (Date.now() - ultima < MINUTOS_RESPUESTAS * 60 * 1000) return;
  props.setProperty('firmasUltimaVuelta', String(Date.now()));

  const vistas = JSON.parse(props.getProperty(PROP_FIRMAS) || '{}');
  const hilos = GmailApp.search('from:docusign.net subject:Completado subject:"Términos y Condiciones" newer_than:14d', 0, 30);
  hilos.forEach(h => h.getMessages().forEach(m => {
    const id = m.getId();
    if (vistas[id] || !/^Completado:/i.test(m.getSubject())) return;
    const constancia = m.getAttachments({ includeInlineImages: false }).filter(a => /constancia/i.test(a.getName()))[0];
    try {
      const r = pedir(API_FIRMAS, {
        pais: PAIS,
        message_id: id,
        asunto: m.getSubject(),
        recibido_at: m.getDate().toISOString(),
        pdf: constancia ? Utilities.base64Encode(constancia.getBytes()) : null,
      });
      // Anotada o no (alguien que no está en la Matrix): no se vuelve a mandar.
      vistas[id] = Date.now();
      Logger.log('Firma ' + PAIS + ': ' + (r.anotada ? 'anotada' + (r.distintos && r.distintos.length ? ' · no coincide ' + r.distintos.join(', ') : '') : r.motivo));
    } catch (err) {
      // Si falla la Matrix se reintenta en la próxima vuelta.
      Logger.log('Firma ' + PAIS + ' ' + id + ': ' + err.message);
    }
  }));
  Object.keys(vistas).forEach(id => { if (Date.now() - vistas[id] > 30 * 86400000) delete vistas[id]; });
  props.setProperty(PROP_FIRMAS, JSON.stringify(vistas));
}

// Para probar a mano desde el editor: manda los Completado de las últimas dos
// semanas (los ya anotados la Matrix los ignora).
function probarFirmas() {
  const props = PropertiesService.getScriptProperties();
  props.deleteProperty('firmasUltimaVuelta');
  props.deleteProperty(PROP_FIRMAS);
  revisarFirmas(props);
}

/* ---------- Formularios de Últimos pasos ---------- */

function revisarFormularios(props) {
  if (Session.getEffectiveUser().getEmail().toLowerCase() !== CUENTA_FORMULARIOS) return;
  const ultima = Number(props.getProperty('formulariosUltimaVuelta') || 0);
  if (Date.now() - ultima < MINUTOS_RESPUESTAS * 60 * 1000) return;
  props.setProperty('formulariosUltimaVuelta', String(Date.now()));

  FORMULARIOS.forEach(f => {
    // formDesde2_: con el link a la fila. El cambio de nombre hace que la primera
    // vuelta reenvíe las dos semanas y complete el link de las ya tildadas.
    const clave = 'formDesde2_' + (f.id || f.planilla);
    // La primera vez mira dos semanas para atrás.
    const desde = new Date(Number(props.getProperty(clave) || (Date.now() - 14 * 86400000)));
    const hasta = Date.now();
    const lista = respuestasDesde(f, desde);
    if (lista.length) {
      const res = pedir(API_FORMULARIOS, { form: f.form, respuestas: lista });
      if (res.marcadas) Logger.log(f.form + ': ' + res.marcadas + ' tildadas.');
    }
    // Recién después de que la Matrix las recibió.
    props.setProperty(clave, String(hasta));
  });
}

// Para probar a mano desde el editor (y aceptar el permiso de formularios).
function chequearFormularios() {
  FORMULARIOS.forEach(f => {
    const lista = respuestasDesde(f, new Date(0));
    Logger.log(f.form + ': "' + tituloFormulario(f) + '", ' + lista.length + ' respuestas, ' + lista.filter(r => r.fila).length + ' con fila en la planilla.');
  });
  Logger.log('Matrix OK: ' + JSON.stringify(pedir(API_FORMULARIOS, { form: 'info_plataforma', respuestas: [] })));
}

function pedir(url, cuerpo) {
  const opciones = { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true };
  if (cuerpo) {
    opciones.method = 'post';
    opciones.contentType = 'application/json';
    opciones.payload = JSON.stringify(cuerpo);
  }
  const r = UrlFetchApp.fetch(url, opciones);
  let json = {};
  try { json = JSON.parse(r.getContentText()); } catch (e) {}
  if (r.getResponseCode() >= 300) throw new Error(json.error || ('HTTP ' + r.getResponseCode()));
  return json;
}

function leerCola() {
  const r = UrlFetchApp.fetch(API + '?pais=' + PAIS, {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
  });
  let json = {};
  try { json = JSON.parse(r.getContentText()); } catch (e) {}
  if (r.getResponseCode() >= 300) throw new Error('No pude leer la cola: ' + (json.error || ('HTTP ' + r.getResponseCode())));
  return json.mails || [];
}

// Si el aviso falla, tira error: lo mandado queda en PROP_ENVIADOS y se vuelve
// a avisar en la próxima vuelta sin mandar de nuevo.
function avisar(resultados) {
  const r = UrlFetchApp.fetch(API, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ pais: PAIS, resultados: resultados }),
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
  });
  if (r.getResponseCode() >= 300) {
    let json = {};
    try { json = JSON.parse(r.getContentText()); } catch (e) {}
    throw new Error('No pude avisar a la Matrix: ' + (json.error || ('HTTP ' + r.getResponseCode())));
  }
}

// Manda un mail de la cola. Devuelve el id del hilo o tira error con el motivo
// (el motivo es lo que se ve en la ficha).
function procesarUno(m) {
  const prueba = MODO_PRUEBA || m.modo_prueba === true;
  if (prueba && !DESTINO_PRUEBA) throw new Error('Falta DESTINO_PRUEBA');
  if (!prueba && !esMail(m.para)) throw new Error('Mail de destino inválido: ' + m.para);

  const mail = armarMail(m);
  if (mail.error) throw new Error(mail.error);
  if (mail.html.indexOf('COMPLETAR') !== -1) throw new Error('El mail "' + m.tipo + '" tiene datos sin completar para ' + PAIS);

  const destino = prueba ? DESTINO_PRUEBA : m.para;
  const asunto = (prueba ? '[PRUEBA → ' + m.para + '] ' : '') + mail.asunto;
  return enviar(destino, asunto, mail.html, m.thread_id || null);
}

// Arma asunto y cuerpo según el tipo. Devuelve { asunto, html } o { error }.
function armarMail(m) {
  const primer = String(m.nombre || '').trim().split(/\s+/)[0] || '';
  const linkAgenda = AGENDA[m.recruiter];
  switch (m.tipo) {
    case 'propuesta':
      if (PAIS === 'UY') return { asunto: ASUNTO_PROPUESTA, html: cuerpoPropuestaUY(primer) };
      if (!linkAgenda) return { error: 'Recruiter sin agenda: ' + m.recruiter };
      return { asunto: ASUNTO_PROPUESTA, html: cuerpoPropuesta(primer, linkAgenda) };
    case 'agenda_uy':
      if (PAIS !== 'UY') return { error: 'agenda_uy es solo para Uruguay' };
      if (!linkAgenda) return { error: 'Recruiter sin agenda: ' + m.recruiter };
      return { asunto: ASUNTO_AGENDA_UY, html: cuerpoAgendaUY(primer, linkAgenda) };
    case 'proximo':    return { asunto: ASUNTO_PROXIMOS, html: cuerpoProximos(primer) };
    case 'ultimos':    return { asunto: ASUNTO_ULTIMOS, html: cuerpoUltimos(primer) };
    case 'tyc':        return { asunto: ASUNTO_CONTRATO, html: cuerpoContrato(primer) };
    case 'comienza':   return { asunto: ASUNTO_COMIENZA, html: cuerpoComienza(primer) };
    case 'devolucion': return { asunto: ASUNTO_DEVOLUCION, html: cuerpoDevolucion(primer) };
    case 'cierre_ausente':
      return { asunto: ASUNTO_CIERRE, html: cuerpoCierreSinRespuesta(primer, 'Como no pudimos concretar la entrevista, damos por cerrado el proceso de selección.') };
    case 'cierre_sin_respuesta':
      return { asunto: ASUNTO_CIERRE, html: cuerpoCierreSinRespuesta(primer, 'Como no recibimos respuesta dentro de los plazos del proceso, lo damos por cerrado.') };
    case 'cierre_desiste': return { asunto: ASUNTO_CIERRE, html: cuerpoCierreDesiste(primer) };
    case 'devolucion_junior': return { asunto: ASUNTO_DEVOLUCION, html: cuerpoDevolucionJunior(primer) };
    default:           return { error: 'Tipo de mail desconocido: ' + m.tipo };
  }
}

function tiposDelPais() {
  const tipos = ['propuesta', 'proximo', 'ultimos', 'tyc', 'comienza', 'devolucion', 'cierre_ausente', 'cierre_sin_respuesta', 'cierre_desiste', 'devolucion_junior'];
  if (PAIS === 'UY') tipos.splice(1, 0, 'agenda_uy');
  return tipos;
}

function esMail(s) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || '').trim());
}


/* ===================== ENVÍO ===================== */

// Manda el mail y devuelve el id del hilo.
//
// Para responder en el hilo NO se usa GmailThread.reply(): responde al
// remitente del último mensaje, que suele ser la propia talent@ (el mail
// anterior lo mandamos nosotras) o la persona real aunque estemos en prueba.
// Con la Gmail API el destinatario es siempre el que elegimos acá.
function enviar(destino, asunto, html, threadId) {
  if (gmailAvanzadoDisponible()) {
    let hilo = null;
    if (threadId) {
      try { hilo = GmailApp.getThreadById(threadId); } catch (e) { hilo = null; }
      if (!hilo) Logger.log('No pude abrir el hilo ' + threadId + ': va como mail nuevo.');
    }
    return enviarConApi(destino, asunto, html, hilo);
  }
  if (threadId) Logger.log('Sin Gmail API no puedo responder en el hilo ' + threadId + ': va como mail nuevo.');
  GmailApp.sendEmail(destino, asunto, textoPlano(html), { htmlBody: html, name: NOMBRE_REMITENTE });
  return buscarHiloEnviado(destino, asunto);
}

function gmailAvanzadoDisponible() {
  return typeof Gmail !== 'undefined' && Gmail.Users && Gmail.Users.Messages;
}

function enviarConApi(destino, asunto, html, hilo) {
  const cab = [
    'From: ' + mimeEncabezado(NOMBRE_REMITENTE) + ' <' + Session.getEffectiveUser().getEmail() + '>',
    'To: ' + destino,
  ];
  let asuntoFinal = asunto;
  if (hilo) {
    // Gmail solo mete el mensaje en el hilo si el asunto coincide: por eso se
    // usa el del hilo ("Re: Propuesta Tu Terapia") y no el del tipo de mail.
    const base = hilo.getFirstMessageSubject() || asunto;
    asuntoFinal = /^re:/i.test(base) ? base : 'Re: ' + base;
    const msgs = hilo.getMessages();
    const ultimoId = msgs[msgs.length - 1].getHeader('Message-ID');
    if (ultimoId) {
      cab.push('In-Reply-To: ' + ultimoId);
      cab.push('References: ' + ultimoId);
    }
  }
  const limite = 'tt_' + Utilities.getUuid().replace(/-/g, '');
  cab.push('Subject: ' + mimeEncabezado(asuntoFinal));
  cab.push('MIME-Version: 1.0');
  cab.push('Content-Type: multipart/alternative; boundary="' + limite + '"');
  const crudo = cab.join('\r\n') + '\r\n\r\n' +
    '--' + limite + '\r\n' + parteMime('text/plain', textoPlano(html)) +
    '--' + limite + '\r\n' + parteMime('text/html', html) +
    '--' + limite + '--';
  const recurso = { raw: Utilities.base64EncodeWebSafe(crudo, Utilities.Charset.UTF_8) };
  if (hilo) recurso.threadId = hilo.getId();
  const enviado = Gmail.Users.Messages.send(recurso, 'me');
  return enviado.threadId;
}

function parteMime(tipo, contenido) {
  const b64 = Utilities.base64Encode(contenido, Utilities.Charset.UTF_8).replace(/(.{76})/g, '$1\r\n');
  return 'Content-Type: ' + tipo + '; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' + b64 + '\r\n';
}

// Asuntos y nombres con tildes o flechas tienen que ir codificados en el encabezado.
function mimeEncabezado(s) {
  return '=?UTF-8?B?' + Utilities.base64Encode(s, Utilities.Charset.UTF_8) + '?=';
}

// GmailApp.sendEmail no devuelve el hilo: se lo busca entre los enviados.
function buscarHiloEnviado(destino, asunto) {
  Utilities.sleep(2000); // Gmail tarda un poco en indexar el enviado
  const hilos = GmailApp.search('in:sent to:' + destino + ' subject:"' + asunto.replace(/"/g, '') + '" newer_than:1d', 0, 5);
  if (!hilos.length) return null;
  hilos.sort((a, b) => b.getLastMessageDate() - a.getLastMessageDate());
  return hilos[0].getId();
}

function textoPlano(html) {
  return String(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|h\d)>/gi, '\n')
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/gi, '$2 ($1)')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (x, n) => String.fromCodePoint(Number(n)))
    .replace(/&rarr;/g, '→')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}


/* ===================== CUERPOS DE LOS MAILS ===================== */
// Diseño copiado de los mails que Talent manda hoy desde Gmail (propuesta de
// Uruguay y T&C de Argentina): mismo marco, mismo stepper y mismos estilos.
// Todos los mails se arman con el marco y los componentes de abajo para que no
// se desfasen entre sí. Los textos son los del código de Talent; lo que cambia
// por país sale de CONF.

// El mismo PNG que Talent pega inline (blanco sobre transparente, 1200x369),
// alojado en el dashboard: una imagen cid: no se ve en las respuestas del hilo.
const LOGO_URL = 'https://tuterapia-rrhh-dashboard.vercel.app/mail/logo-tuterapia.png';


/* ---------- Marco ---------- */

// pasoActual: 0 a 4 en el stepper, o null para un mail sin stepper. Con .5
// (2.5 = Evaluación) el paso actual va a medio completar: Evaluación tiene dos
// partes (entrevista y situacional) e Ingreso dos (formularios y T&C).
function marco(pasoActual, contenidoHtml) {
  const dominio = CONF[PAIS].dominio;
  return '<table width="560" cellpadding="0" cellspacing="0" border="0" style="color:rgb(0,0,0);font-family:Georgia,serif;font-size:medium;background-color:rgb(254,250,245);max-width:560px;width:560px"><tbody>' +
    '<tr><td style="background-color:rgb(117,183,129);border-radius:12px 12px 0px 0px;padding:22px 36px"><table width="100%" cellpadding="0" cellspacing="0" border="0"><tbody><tr>' +
    '<td><img src="' + LOGO_URL + '" alt="tuterapia" width="155" height="48"></td>' +
    '<td align="right"><span style="font-family:Arial,sans-serif;font-size:11px;color:rgba(255,255,255,0.75);letter-spacing:1px;text-transform:uppercase;white-space:nowrap">Equipo de Talent</span></td>' +
    '</tr></tbody></table></td></tr>' +
    (pasoActual === null || pasoActual === undefined ? '' : stepperHtml(pasoActual)) +
    '<tr><td style="background-color:rgb(255,255,255);padding:36px 36px 28px;border-left:1px solid rgb(237,232,224);border-right:1px solid rgb(237,232,224)">' +
    contenidoHtml +
    '</td></tr>' +
    '<tr><td style="background-color:rgb(38,69,52);border-radius:0px 0px 12px 12px;padding:16px 36px"><p style="margin:0px;font-family:Arial,sans-serif;font-size:11px;color:rgba(255,255,255,0.5);text-align:center">' +
    '<a href="http://' + dominio + '" target="_blank" style="color:rgba(255,255,255,0.75);text-decoration:none">' + dominio + '</a> · Este mail es parte del proceso de selección de Tu Terapia</p></td></tr>' +
    '</tbody></table>';
}

// Pasos hechos: círculo verde con ✓ y conector verde. Paso actual: círculo con
// borde oscuro y punto, o mitad verde y mitad blanca si ya hizo la primera
// parte del paso. Pasos que faltan: círculo blanco y conector claro.
function stepperHtml(paso) {
  const actual = Math.floor(paso);
  const mitad = paso !== actual;
  const pasos = ["Aplicación", "Propuesta", "Evaluación", "Ingreso", "Onboarding"];
  let circulos = '', etiquetas = '';
  pasos.forEach((p, i) => {
    if (i > 0) {
      circulos += '<td valign="middle" style="padding:0px 2px"><div style="height:2px;background:' +
        (i - 1 < actual ? 'rgb(117,183,129)' : 'rgb(212,232,212)') + ';font-size:0px;line-height:0">\u00a0</div></td>';
      etiquetas += '<td></td>';
    }
    let circ, lab;
    if (i < actual) {
      circ = '<div style="width:26px;height:26px;background:rgb(117,183,129);border-radius:13px;border:2px solid rgb(117,183,129);margin:0px auto;line-height:26px"><span style="color:rgb(255,255,255);font-size:14px;font-family:Arial,sans-serif;font-weight:bold">&#10003;</span></div>';
      lab = 'color:rgb(90,121,104);';
    } else if (i === actual && mitad) {
      circ = '<table cellpadding="0" cellspacing="0" border="0" align="center" style="border:3px solid rgb(38,69,52);border-radius:13px;border-collapse:separate"><tbody><tr>' +
        '<td style="width:13px;height:26px;background:rgb(117,183,129);border-radius:10px 0px 0px 10px;font-size:0px;line-height:0">\u00a0</td>' +
        '<td style="width:13px;height:26px;background:rgb(255,255,255);border-radius:0px 10px 10px 0px;font-size:0px;line-height:0">\u00a0</td>' +
        '</tr></tbody></table>';
      lab = 'color:rgb(38,69,52);font-weight:700;';
    } else if (i === actual) {
      circ = '<table cellpadding="0" cellspacing="0" border="0" align="center"><tbody><tr><td align="center" valign="middle" style="width:26px;height:26px;background:rgb(117,183,129);border-radius:13px;border:3px solid rgb(38,69,52)"><div style="width:8px;height:8px;background:rgb(38,69,52);border-radius:4px;margin:0px auto"></div></td></tr></tbody></table>';
      lab = 'color:rgb(38,69,52);font-weight:700;';
    } else {
      circ = '<div style="width:26px;height:26px;background:rgb(255,255,255);border-radius:13px;border:2px solid rgb(212,232,212);margin:0px auto;font-size:0px;line-height:0">\u00a0</div>';
      lab = 'color:rgb(170,170,170);';
    }
    circulos += '<td width="10%" align="center" valign="middle">' + circ + '</td>';
    etiquetas += '<td width="10%" align="center" style="padding-top:5px"><span style="font-size:10px;' + lab + 'font-family:Arial,sans-serif">' + p + '</span></td>';
  });
  return '<tr><td style="background-color:rgb(240,247,240);border-bottom:1px solid rgb(224,235,224);padding:16px 36px"><table width="100%" cellpadding="0" cellspacing="0" border="0"><tbody>' +
    '<tr>' + circulos + '</tr><tr>' + etiquetas + '</tr></tbody></table></td></tr>';
}


/* ---------- Componentes ---------- */

function margen(abajo) {
  return abajo ? 'margin:0px 0px ' + abajo + 'px' : 'margin:0px';
}

// Párrafo normal (15px). abajo = margen inferior en px; interlineado 1.65 salvo que se pida otro.
function parrafo(html, abajo, interlineado) {
  return '<p style="' + margen(abajo) + ';font-family:Arial,sans-serif;font-size:15px;color:rgb(61,61,61);line-height:' + (interlineado || '1.65') + '">' + html + '</p>';
}

// Párrafo chico (14px), para recuadros y pasos numerados.
function parrafoChico(html, abajo) {
  return '<p style="' + margen(abajo) + ';font-family:Arial,sans-serif;font-size:14px;color:rgb(61,61,61);line-height:1.65">' + html + '</p>';
}

function saludo(html, abajo) {
  return '<p style="' + margen(abajo) + ';font-family:Arial,sans-serif;font-size:15px;color:rgb(38,69,52);line-height:1.6">' + html + '</p>';
}

function tituloSeccion(texto) {
  return '<p style="margin:0px 0px 14px;font-family:Arial,sans-serif;font-size:12px;font-weight:700;color:rgb(117,183,129);letter-spacing:1.2px;text-transform:uppercase">' + texto + '</p>';
}

function divisor(abajo) {
  return '<div style="height:1px;background-color:rgb(237,232,224);margin-bottom:' + abajo + 'px"></div>';
}

function enlace(href, texto) {
  return '<a style="color:rgb(117,183,129)" href="' + href + '" target="_blank">' + texto + '</a>';
}

function notaChica(html, abajo) {
  return '<p style="' + margen(abajo) + ';font-family:Arial,sans-serif;font-size:11px;color:rgb(170,170,170);line-height:1.5">' + html + '</p>';
}

function notaItalica(html, abajo) {
  return '<p style="' + margen(abajo) + ';font-family:Arial,sans-serif;font-size:13px;color:rgb(136,136,136);line-height:1.55;font-style:italic">' + html + '</p>';
}

// Recuadro con borde izquierdo ámbar (avisos).
function notaAmbar(contenidoHtml, abajo) {
  return '<table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:' + abajo + 'px"><tbody><tr><td style="background-color:rgb(254,250,245);border-width:1px 1px 1px 3px;border-style:solid;border-color:rgb(237,232,224) rgb(237,232,224) rgb(237,232,224) rgb(252,208,127);border-radius:6px;padding:14px 16px">' +
    contenidoHtml + '</td></tr></tbody></table>';
}

// Recuadro verde claro (beneficios, confirmaciones).
function cajaVerde(contenidoHtml, abajo) {
  return '<table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:rgb(245,249,245);border-radius:6px;margin-bottom:' + abajo + 'px"><tbody><tr><td style="padding:18px 20px">' +
    contenidoHtml + '</td></tr></tbody></table>';
}

// Recuadro neutro, con el borde de las notas pero sin el color de aviso.
function cajaNeutra(contenidoHtml, abajo) {
  return '<table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:' + abajo + 'px"><tbody><tr><td style="background-color:rgb(254,250,245);border:1px solid rgb(237,232,224);border-radius:6px;padding:16px 18px">' +
    contenidoHtml + '</td></tr></tbody></table>';
}

function cajaBeneficios(items) {
  return cajaVerde(items.map((it, i) =>
    '<p style="' + (i === items.length - 1 ? 'margin:0px' : 'margin:0px 0px 10px') + ';font-family:Arial,sans-serif;font-size:14px;color:rgb(38,69,52);line-height:1.7"><strong style="color:rgb(117,183,129)">·</strong> ' + it + '</p>'
  ).join(''), 14);
}

// filas: [[modalidad, monto], ...]
function filasHonorarios(filas) {
  return '<table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:8px"><tbody>' +
    filas.map(f =>
      '<tr><td style="padding:9px 14px;background-color:rgb(245,249,245);border-left:3px solid rgb(117,183,129);border-radius:4px;font-family:Arial,sans-serif;font-size:14px;color:rgb(38,69,52)">' +
      f[0] + '  ·  <strong>' + f[1] + '</strong> <span style="color:rgb(136,136,136);font-size:12px">(IVA incl.)</span></td></tr>'
    ).join('<tr><td style="height:5px"></td></tr>') +
    '</tbody></table>';
}

// Tabla de los primeros tres meses. filas: [{ nombre, desc, barra, meses: [[ses, monto] x3] }].
// La última fila (el escenario más activo) va resaltada, como en el mail de Talent.
function tablaEscenarios(filas) {
  const th = 'padding:10px 8px;font-family:Arial,sans-serif;font-size:11px;font-weight:700;color:rgba(255,255,255,0.7);letter-spacing:0.8px;text-transform:uppercase;text-align:center';
  let html = '<table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-radius:8px;overflow:hidden;margin-bottom:8px"><tbody>' +
    '<tr style="background-color:rgb(38,69,52)"><td style="padding:10px 14px;font-family:Arial,sans-serif;font-size:11px;font-weight:700;color:rgba(255,255,255,0.7);letter-spacing:0.8px;text-transform:uppercase;width:166.55px">Escenario</td>' +
    '<td style="' + th + '">Mes 1</td><td style="' + th + '">Mes 2</td><td style="' + th + '">Mes 3</td></tr>';
  filas.forEach((f, i) => {
    const ultima = i === filas.length - 1;
    const borde = ultima ? '' : ';border-bottom:1px solid rgb(232,239,232)';
    html += '<tr' + (ultima ? ' style="background-color:rgb(238,246,238)"' : (i % 2 === 0 ? ' style="background-color:rgb(245,249,245)"' : '')) + '>' +
      '<td style="padding:12px 14px' + borde + '">' +
      '<div style="font-family:Arial,sans-serif;font-size:13px;' + (ultima ? 'font-weight:700;' : '') + 'color:rgb(38,69,52);margin-bottom:4px">' + f.nombre + '</div>' +
      '<div style="font-family:Arial,sans-serif;font-size:11px;color:rgb(90,121,104);margin-bottom:7px">' + f.desc + '</div>' +
      '<div style="height:4px;background:' + (ultima ? 'rgb(197,223,197)' : 'rgb(224,235,224)') + ';border-radius:2px"><div style="width:' + f.barra + ';height:4px;background:' + (ultima ? 'rgb(38,69,52)' : 'rgb(117,183,129)') + ';border-radius:2px"></div></div></td>' +
      f.meses.map(m =>
        '<td style="padding:12px 8px;font-family:Arial,sans-serif;font-size:12px;color:' + (ultima ? 'rgb(38,69,52)' : 'rgb(90,121,104)') + ';text-align:center' + borde + '">' +
        '<strong>' + m[0] + '</strong><br><span style="font-size:11px;color:' + (ultima ? 'rgb(90,121,104)' : 'rgb(136,136,136)') + '">' + m[1] + '</span></td>'
      ).join('') + '</tr>';
  });
  return html + '</tbody></table>';
}

// Botón verde centrado (llamados a la acción).
function boton(href, texto, abajo) {
  return '<table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:' + abajo + 'px"><tbody><tr><td align="center">' +
    '<table cellpadding="0" cellspacing="0" border="0" align="center"><tbody><tr><td align="center" style="background-color:rgb(117,183,129);border-radius:8px">' +
    '<a href="' + href + '" target="_blank" style="display:inline-block;padding:13px 28px;font-family:Arial,sans-serif;font-size:15px;font-weight:bold;color:rgb(255,255,255);text-decoration:none">' + texto + '</a>' +
    '</td></tr></tbody></table></td></tr></tbody></table>';
}

// Link en recuadro (formularios).
function linkEnCaja(href, texto, abajo) {
  return '<table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:' + abajo + 'px"><tbody><tr><td style="padding:11px 14px;background-color:rgb(245,249,245);border-left:3px solid rgb(117,183,129);border-radius:4px">' +
    '<a href="' + href + '" target="_blank" style="font-family:Arial,sans-serif;font-size:14px;font-weight:bold;color:rgb(38,69,52);text-decoration:none">' + texto + '</a></td></tr></tbody></table>';
}

// Paso numerado dentro del cuerpo (círculo verde con el número + título).
function pasoNumerado(n, titulo, contenidoHtml, abajo) {
  return '<table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:' + abajo + 'px"><tbody><tr>' +
    '<td valign="top" width="40" style="width:40px"><div style="width:26px;height:26px;background:rgb(117,183,129);border-radius:13px;text-align:center;line-height:26px;font-family:Arial,sans-serif;font-size:14px;font-weight:bold;color:rgb(255,255,255)">' + n + '</div></td>' +
    '<td valign="top"><p style="margin:0px 0px 8px;font-family:Arial,sans-serif;font-size:16px;font-weight:700;color:rgb(38,69,52);line-height:1.6">' + titulo + '</p>' + contenidoHtml + '</td>' +
    '</tr></tbody></table>';
}

function firma(despedida, conMarca) {
  return '<p style="margin:0px;font-family:Arial,sans-serif;font-size:15px;color:rgb(61,61,61);line-height:1.6">' + (despedida || 'Saludos,') +
    '<br><font color="#264534"><b>Equipo de Talent</b></font>' +
    (conMarca === false ? '' : '<br style="color:rgb(0,0,0)"><span style="color:rgb(136,136,136);font-size:13px">Tu Terapia</span>') + '</p>';
}


/* ---------- Mails ---------- */

// Lo común a la propuesta de los dos países. d trae lo que cambia por país;
// cierre es lo que va entre el último divisor y la firma.
function propuestaHtml(primerNombre, d, cierre) {
  const hola = primerNombre ? "Hola <strong>" + primerNombre + "</strong>, ¿cómo estás?" : "Hola, ¿cómo estás?";
  return marco(1,
    saludo(hola, 20) +
    parrafo('Qué bueno que hayas completado el formulario y que cumplas con los requisitos para sumarte al equipo de psicólogos clínicos más grande de Latinoamérica: la comunidad Tu Terapia.', 20) +
    parrafo('Quería contarte cómo funciona esto en la práctica, para que puedas evaluar si te interesa avanzar.', 28) +
    divisor(28) +
    tituloSeccion('Lo que tenés al sumarte') +
    cajaBeneficios([
      '<strong>Pacientes que llegan a vos</strong>, sin necesidad de invertir en marketing personal.',
      '<strong>Supervisiones grupales mensuales</strong> en TCC, Psicoanálisis, Integrativa y Gestalt / Psicología Positiva.',
      '<strong>Clinical Lab quincenal</strong> para presentar casos e intercambiar con colegas.',
      '<strong>Espacio mensual de autocuidado</strong> para hablar entre colegas de esas cosas que no se suelen hablar.',
      '<strong>Descuentos en formación continua</strong> con instituciones por convenio.',
      '<strong>10% off en la plataforma</strong> para tu proceso terapéutico o supervisión individual.',
      '<strong>Comunidad de colegas</strong> en grupos por país, con dinámicas mensuales.',
      d.consultorios,
    ]) +
    notaItalica('Y seguimos sumando: continuamente cerramos nuevos convenios y espacios para el equipo.', 28) +
    divisor(28) +
    tituloSeccion('¿Cuánto podés ganar?') +
    parrafo('Los honorarios por sesión son:', 14, '1.6') +
    filasHonorarios(d.honorarios) +
    notaChica(d.notaHonorarios, 20) +
    parrafo('Para darte una idea del arranque, así pueden ser tus primeros tres meses en Tu Terapia. Tené en cuenta que son <b>promedios de los distintos valores según la modalidad de consulta</b> — muchos psicólogos superan estos números:', 16) +
    tablaEscenarios(d.escenarios) +
    notaChica('Estimación basada en mix de modalidades. Valores en ' + d.moneda + '.', 20) +
    parrafo('El primer mes suele ser más lento — es el período de activación del perfil. A partir del segundo, la agenda empieza a moverse de verdad.', 14) +
    notaAmbar(parrafo('El escenario en el que te ubiques depende de vos, no de la suerte. Los psicólogos que arrancan más rápido tienen algunas cosas en común: cargan 20 horas o más de disponibilidad, ofrecen atención online y presencial, responden rápido a los potenciales pacientes y mantienen su perfil siempre actualizado.', 14), 28) +
    divisor(24) +
    cierre +
    firma());
}

function cuerpoPropuesta(primerNombre, linkAgenda) {
  return propuestaHtml(primerNombre, {
    consultorios: '<strong>Descuentos en alquiler de consultorios</strong>, para que puedas atender de forma presencial sin los costos habituales.',
    honorarios: [
      ['Online', '$21.500 pesos argentinos'],
      ['Presencial', '$30.000 pesos argentinos'],
      ['Desde el exterior', '$26.000 pesos argentinos'],
    ],
    notaHonorarios: 'Los honorarios se actualizan en el tarifario.',
    moneda: 'pesos argentinos',
    // Desde el 1/1/2027. Tranquilo va al valor online (es solo online); los otros
    // dos, al promedio entre online y presencial.
    // Barras proporcionales a las sesiones del mes 3 (la más larga = 166.55px, como en el mail de Talent).
    escenarios: [
      { nombre: '&#127793; Tranquilo', desc: 'menos de 15 hs semanales disponibles · online', barra: '49.965px',
        meses: [['1 ses', '$21.500'], ['4 ses', '$86.000'], ['6 ses', '$129.000']] },
      { nombre: '&#11088; Estándar', desc: '15 a 20 hs semanales disponibles · online y presencial', barra: '99.93px',
        meses: [['2 ses', '$51.500'], ['7 ses', '$180.250'], ['12 ses', '$309.000']] },
      { nombre: '&#127807; Activo', desc: '20 hs o más disponibles · online y presencial', barra: '166.55px',
        meses: [['4 ses', '$103.000'], ['14 ses', '$360.500'], ['20 ses', '$515.000']] },
    ],
  },
    parrafo('Si la propuesta te interesa y querés continuar con el proceso de selección, podés agendar tu entrevista directamente acá: ' + enlace(linkAgenda, 'agendar entrevista') + '. Si por algún motivo necesitás reprogramarla, te pedimos que la canceles desde el calendario y nos escribas para contarnos el motivo, con un mínimo de 24 horas de anticipación.', 10, '1.6') +
    parrafo('En la confirmación de la reserva hay información importante para que leas antes de la entrevista.', 10, '1.6'));
}

// Propuesta de Uruguay: sin link de agenda, pide antes el comprobante de DGI.
function cuerpoPropuestaUY(primerNombre) {
  return propuestaHtml(primerNombre, {
    consultorios: '<strong>Descuentos en alquiler de consultorios</strong> en distintas zonas de Montevideo, para que puedas atender de forma presencial sin los costos habituales.',
    honorarios: [
      ['Online', '$950 pesos uruguayos'],
      ['Presencial', '$1.150 pesos uruguayos'],
      ['Desde el exterior', '$1.050 pesos uruguayos'],
    ],
    notaHonorarios: 'Los honorarios se mantienen fijos durante todo el año.',
    moneda: 'pesos uruguayos',
    // Anchos tal cual el mail de Talent de Uruguay.
    escenarios: [
      { nombre: '&#127793; Tranquilo', desc: 'menos de 15 hs semanales disponibles · online', barra: '49.9625px',
        meses: [['1 ses', '$950'], ['3 ses', '$2.850'], ['5 ses', '$4.750']] },
      { nombre: '&#11088; Estándar', desc: '15 a 20 hs semanales disponibles · online y presencial', barra: '99.925px',
        meses: [['1 ses', '$1.050'], ['5 ses', '$5.250'], ['10 ses', '$10.500']] },
      { nombre: '&#128640; Activo', desc: '20 hs semanales disponibles o más · online y presencial', barra: '166.55px',
        meses: [['3 ses', '$3.150'], ['12 ses', '$12.600'], ['18 ses', '$18.900']] },
    ],
  },
    tituloSeccion('Antes de agendar tu entrevista') +
    notaAmbar(
      parrafoChico('Para trabajar con Tu Terapia en Uruguay necesitás tener una <b>empresa unipersonal inscripta en DGI</b>, porque los honorarios se facturan.', 10) +
      parrafoChico('Si la propuesta te interesa y querés continuar, <b>respondé este mail adjuntando el comprobante de inscripción de tu unipersonal en DGI</b>. Apenas lo recibamos, te mandamos el link para que agendes tu entrevista.', 0), 8) +
    notaChica('Si todavía no la tenés abierta y tenés dudas, escribinos y lo vemos.', 20));
}

// "Agendá tu meet" (Uruguay): sale cuando llega el comprobante, en el hilo de la propuesta.
function cuerpoAgendaUY(primerNombre, linkAgenda) {
  const hola = primerNombre ? "Hola <b>" + primerNombre + "</b>, ¿cómo estás?" : "Hola, ¿cómo estás?";
  return marco(1,
    saludo(hola, 20) +
    cajaVerde('<p style="margin:0px;font-family:Arial,sans-serif;font-size:15px;color:rgb(38,69,52);line-height:1.6"><strong style="color:rgb(117,183,129)">&#10003;</strong> <b>Recibimos el comprobante de tu unipersonal.</b> ¡Gracias!</p>', 20) +
    parrafo('Ya podés agendar tu entrevista con nosotras. Elegí el día y horario que mejor te quede:', 20) +
    boton(linkAgenda, 'Agendar entrevista', 24) +
    parrafo('Si por algún motivo necesitás reprogramarla, te pedimos que la canceles desde el calendario y nos escribas para contarnos el motivo, con un mínimo de 24 horas de anticipación.', 14) +
    parrafo('En la confirmación de la reserva hay información importante para que leas antes de la entrevista.', 20) +
    firma());
}

function cuerpoProximos(primerNombre) {
  const hola = primerNombre ? "¡Hola, " + primerNombre + "! &#127881;" : "¡Hola! &#127881;";
  const c = CONF[PAIS];
  return marco(2.5,
    saludo(hola, 12) +
    parrafo('Muy buenas noticias — avanzás a la siguiente etapa del proceso de selección de Tu Terapia.', 20) +
    divisor(28) +
    tituloSeccion('FORMULARIO SITUACIONAL') +
    parrafo('El próximo paso es completar un breve formulario de preguntas situacionales. Nos ayuda a conocerte mejor y entender tu forma de trabajar y pensar clínicamente.', 20) +
    notaAmbar(parrafoChico('Es importante que lo completes dentro del <b>próximo día hábil</b> para no perder el lugar en el proceso.', 0), 24) +
    boton(c.linkSituacional, 'Completar formulario situacional', 28) +
    divisor(24) +
    parrafo('Cualquier duda respondé este mail.', 10, '1.6') +
    firma());
}

function cuerpoUltimos(primerNombre) {
  const hola = primerNombre ? "¡Hola, " + primerNombre + "! &#127881;" : "¡Hola! &#127881;";
  const c = CONF[PAIS];
  return marco(3,
    saludo(hola, 12) +
    parrafo('Nos encantó tu perfil y queremos que avances en el proceso de selección de Tu Terapia. Solo quedan dos pasos para formalizar tu incorporación al equipo.', 20) +
    divisor(28) +
    pasoNumerado(1, 'Completá estos formularios',
      parrafoChico('Te van a tomar aproximadamente 15 minutos. Es importante que los envíes dentro de las próximas <b>24 horas</b>:', 12) +
      linkEnCaja(c.linkForm1Perfil, '&#128196; Formulario 1 — Datos para tu perfil', 8) +
      linkEnCaja(c.linkForm2Especialidades, '&#128196; Formulario 2 — Especialidades y preferencias clínicas', 0), 28) +
    divisor(28) +
    pasoNumerado(2, 'Firmá los Términos &amp; Condiciones',
      parrafoChico('Una vez que recibamos los formularios y estén correctos, te enviamos los Términos &amp; Condiciones para formalizar el vínculo — todo es online, no necesitás firmar a mano. Tienen que estar firmados dentro de las <b>48 horas</b> de recibirlos.', 0), 24) +
    notaAmbar(parrafoChico('&#128161; Te recomendamos revisar la carpeta de <b>Spam</b>, a veces pueden llegar ahí desde la página de DocuSign.', 0), 28) +
    divisor(24) +
    parrafo('Quedamos atentos, cualquier duda respondé este mail.', 10, '1.6') +
    firma());
}

// T&C: tal cual el mail que manda Talent hoy.
function cuerpoContrato(primerNombre) {
  const hola = primerNombre ? "¡Hola <strong>" + primerNombre + "</strong>! &#127881;" : "¡Hola! &#127881;";
  const c = CONF[PAIS];
  // Sin nota para el país, el recuadro no va. Si dice COMPLETAR, procesarCola
  // no manda el mail.
  const nota = c.notaMatricula ? notaAmbar(parrafoChico(c.notaMatricula, 0), 28) : '';
  return marco(3.5,
    saludo(hola, 12) +
    parrafo('Recibimos tus formularios correctamente — ya estás muy cerca de formar parte del equipo.', 20) +
    divisor(28) +
    tituloSeccion('ÚLTIMO PASO ANTES DE TU INGRESO') +
    parrafo('En el transcurso del día te vamos a enviar los términos y condiciones en formato digital para que los firmes. Recordá que, una vez recibidos, tenés 48 horas para firmarlos.', 20) +
    parrafo('Una vez firmados, los ingresos se realizan la última semana del mes. Según cómo caiga el calendario, te vamos a contactar en esos días para enviarte todo lo que necesitás para arrancar.', 20) +
    notaAmbar(parrafoChico('&#128161; Te recomendamos revisar la carpeta de <strong>Spam</strong>, a veces pueden llegar ahí desde la página de DocuSign.', 0), nota ? 24 : 28) +
    nota +
    divisor(24) +
    parrafo('Cualquier duda respondé este mail.', 10, '1.6') +
    firma());
}

function cuerpoComienza(primerNombre) {
  const hola = primerNombre ? "¡Hola, " + primerNombre + "! &#127881;" : "¡Hola! &#127881;";
  const c = CONF[PAIS];
  const grupo = (titulo, desc, link, abajo) =>
    '<table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:' + abajo + 'px"><tbody><tr><td style="padding:12px 14px;background-color:rgb(245,249,245);border-left:3px solid rgb(117,183,129);border-radius:4px">' +
    '<p style="margin:0px 0px 4px;font-family:Arial,sans-serif;font-size:14px;font-weight:700;color:rgb(38,69,52)">' + titulo + '</p>' +
    '<p style="margin:0px 0px 8px;font-family:Arial,sans-serif;font-size:13px;color:rgb(90,121,104);line-height:1.5">' + desc + '</p>' +
    '<a style="font-family:Arial,sans-serif;font-size:14px;font-weight:bold;color:rgb(117,183,129);text-decoration:none" href="' + link + '" target="_blank">&rarr; Entrar al grupo</a>' +
    '</td></tr></tbody></table>';
  return marco(4,
    saludo(hola, 12) +
    parrafo('Recibimos los T&amp;C firmados — <b>¡ya sos parte de la comunidad Tu Terapia!</b>', 10) +
    parrafo('Solo quedan algunos pasos para arrancar tu experiencia completa.', 20) +
    divisor(28) +
    pasoNumerado(1, 'Sumate a los grupos de WhatsApp',
      parrafoChico('Es fundamental que te unas a los dos — cada uno cumple un rol clave en tu integración:', 12) +
      grupo('Grupo de tu país', 'Comunidad local, derivaciones y novedades importantes.', c.wppPais, 8) +
      grupo('Grupo de comunicaciones', 'Comunidad de &#127482;&#127486; y &#127462;&#127479;. Caro, nuestra Head of Clinical, comparte información importante para todos.', c.wppComunic, 0), 28) +
    divisor(28) +
    pasoNumerado(2, 'Tu primer paso en la plataforma: nuestro Asistente Virtual',
      parrafoChico('Nuestro Asistente Virtual es tu guía de ingreso. Lo primero que tenés que hacer al unirte es usar nuestro asistente para conocer cómo funciona la plataforma, optimizar tu perfil y arrancar con seguridad.', 12) +
      parrafoChico('Para empezar, entrá a nuestro asistente y apretá el botón <b>Empezar el recorrido</b>: está todo armado para vos.', 16) +
      boton(c.asistente, 'Ir a nuestro Asistente Virtual', 16) +
      notaAmbar(parrafoChico('&#128161; El usuario y contraseña para acceder los encontrás en la <b>descripción de los grupos de WhatsApp</b> — junto con el tarifario de honorarios.', 0), 0), 28) +
    divisor(24) +
    parrafoChico('Para cualquier consulta, escribile a <b>Orne</b> o a <b>Caro</b>.', 20) +
    firma('¡Te damos la bienvenida al equipo!'));
}

// Sin stepper, como en el código de Talent.
// No se presentó / No contesta / Fuera de plazo. Sin "podés volver a
// postularte": Talent no quiere invitar a retomar (pedido de Caro).
function cuerpoCierreSinRespuesta(primerNombre, motivo) {
  const hola = primerNombre ? "Hola <b>" + primerNombre + "</b>, ¿cómo estás?" : "Hola, ¿cómo estás?";
  return marco(null,
    saludo(hola, 20) +
    parrafo('Gracias por tu interés en sumarte a Tu Terapia.', 20) +
    divisor(24) +
    cajaNeutra(parrafo(motivo, 0), 24) +
    divisor(24) +
    parrafo('Muchas gracias por tu tiempo. ¡Mucho éxito!', 10, '1.6') +
    firma('Saludos,', false));
}

// Propuesta económica / Desistió: la decisión fue de la persona.
function cuerpoCierreDesiste(primerNombre) {
  const hola = primerNombre ? "Hola <b>" + primerNombre + "</b>, ¿cómo estás?" : "Hola, ¿cómo estás?";
  return marco(null,
    saludo(hola, 20) +
    parrafo('Gracias por avisarnos y por el tiempo que le dedicaste a este proceso.', 20) +
    divisor(24) +
    cajaNeutra(parrafo('Tomamos tu decisión y damos el proceso por cerrado. Valoramos mucho que te hayas interesado en Tu Terapia.', 0), 24) +
    divisor(24) +
    parrafo('¡Te deseamos mucho éxito en lo que sigue!', 10, '1.6') +
    firma('Saludos,', false));
}

// Muy junior: perfiles que gustaron pero les falta recorrido. A diferencia de
// los cierres, acá sí se deja la puerta abierta (texto aprobado por Caro el
// 30/12/2026).
function cuerpoDevolucionJunior(primerNombre) {
  const hola = primerNombre ? "Hola <b>" + primerNombre + "</b>, ¿cómo estás?" : "Hola, ¿cómo estás?";
  return marco(null,
    saludo(hola, 20) +
    parrafo('Antes que nada, gracias por el tiempo y la dedicación que pusiste en este proceso.', 20) +
    divisor(24) +
    cajaNeutra(
      parrafo('Nos gustó conocerte y valoramos tu entusiasmo por trabajar con pacientes. En este momento avanzamos con profesionales con un poco más de recorrido clínico.', 14) +
      parrafo('Queremos que la experiencia en Tu Terapia sea valiosa para vos y para tus pacientes, por eso te alentamos a seguir tu camino sumando formación y práctica clínica. Nos va a gustar saber de vos más adelante, cuando cuentes con un poco más de experiencia.', 0), 24) +
    divisor(24) +
    parrafo('Muchas gracias por tu confianza en Tu Terapia. ¡Mucho éxito!', 10, '1.6') +
    firma('Saludos,', false));
}

function cuerpoDevolucion(primerNombre) {
  const hola = primerNombre ? "Hola <b>" + primerNombre + "</b>, ¿cómo estás?" : "Hola, ¿cómo estás?";
  return marco(null,
    saludo(hola, 20) +
    parrafo('Antes que nada, gracias por el tiempo y la dedicación que pusiste en este proceso. Sabemos que completar un formulario, grabarte y venir a una entrevista implica un esfuerzo real, y eso lo valoramos.', 20) +
    divisor(24) +
    cajaNeutra(
      parrafo('En esta oportunidad, hemos decidido avanzar con otros perfiles. No es una evaluación de tu trayectoria ni de tu valor como profesional — es simplemente el resultado de la búsqueda en este momento.', 14) +
      parrafo('Te alentamos a seguir construyendo ese camino.', 0), 24) +
    divisor(24) +
    parrafo('Muchas gracias por tu confianza en Tu Terapia. ¡Mucho éxito!', 10, '1.6') +
    firma('Saludos,', false));
}
