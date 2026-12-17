/**
 * Agenda de entrevistas → Matrix (docs/reclutamiento-tablero.md, "Agenda").
 *
 * Va en la cuenta de cada agenda: talent@tuterapia.com.ar (Orne) y
 * people@tuterapia.com.uy (Belu). Cada 5 minutos le avisa a la Matrix qué
 * entrevistas se reservaron, cambiaron de hora o se cancelaron. La Matrix las
 * cruza con la persona: una reserva la pasa a Entrevista, un cambio suma una
 * reprogramación (↻) y una cancelación prende un aviso.
 *
 * En talent@tuterapia.com.ar además avisa las respuestas del formulario
 * situacional (el formulario es de esa cuenta): la Matrix tilda "Respondió
 * el situacional".
 *
 * Cuando Meet termina de guardar la grabación de una entrevista, la adjunta
 * al evento: eso es un cambio más, y el link viaja a la Matrix para la ficha.
 *
 * No manda mails ni toca el calendario ni el formulario: solo lee.
 *
 * Para instalarlo:
 *   1. Servicios → + → Google Calendar API (identificador "Calendar").
 *   2. Correr chequear() y autorizar con la cuenta de la agenda.
 *   3. Correr activar().
 */

/*** CONFIG ***/

const API = 'https://tuterapia-rrhh-dashboard.vercel.app/api/talent/reclu-citas';

// Solo los eventos con esto en el título son entrevistas. Las agendas de
// citas se llaman "Entrevistas Tu Terapia" (Orne) y "Entrevista Tu Terapia"
// (Belu); el resto del calendario (reuniones, seguimientos) no se manda.
const TITULO = /entrevista/i;

// Formulario situacional ("Conociendo más sobre tu mirada clínica"). Solo en
// la cuenta dueña del formulario; en la de Belu queda vacío.
const FORM_SITUACIONAL = Session.getEffectiveUser().getEmail().toLowerCase() === 'talent@tuterapia.com.ar'
  ? '1OEp0W_vVTXR3vWyrcuVxi4DpOF_-UFq0xIKBBcxM9dw'
  : '';
const API_SITUACIONAL = API.replace('/reclu-citas', '/reclu-situacional');

// La primera vez mira desde hace unos días: si alguien reservó antes de
// instalarlo, igual aparece.
const DIAS_ATRAS_PRIMERA_VEZ = 14;

/* ===================== FUNCIONES PARA CORRER A MANO ===================== */

function activar() {
  desactivar();
  ScriptApp.newTrigger('revisarAgenda').timeBased().everyMinutes(5).create();
  Logger.log('Activado: revisa la agenda cada 5 minutos (' + Session.getEffectiveUser().getEmail() + ').');
  revisarAgenda();
}

function desactivar() {
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === 'revisarAgenda') ScriptApp.deleteTrigger(t);
  });
}

// Prueba la conexión sin mandar nada: la Matrix contesta con ceros.
function chequear() {
  Logger.log('Cuenta: ' + Session.getEffectiveUser().getEmail());
  if (typeof Calendar === 'undefined') { Logger.log('Falta agregar el servicio Google Calendar API.'); return; }
  const r = enviar([]);
  Logger.log('Matrix OK: ' + JSON.stringify(r));
  if (FORM_SITUACIONAL) {
    const f = FormApp.openById(FORM_SITUACIONAL);
    Logger.log('Situacional: "' + f.getTitle() + '", ' + f.getResponses().length + ' respuestas.');
    Logger.log('Matrix OK: ' + JSON.stringify(pedir(API_SITUACIONAL, { respuestas: [] })));
  }
}

// Si algo quedó raro, la próxima vuelta vuelve a mirar todo desde el principio.
function empezarDeNuevo() {
  PropertiesService.getScriptProperties().deleteProperty(PROP_SYNC);
  PropertiesService.getScriptProperties().deleteProperty(PROP_SITUACIONAL);
  Logger.log('La próxima vuelta mira de nuevo los últimos ' + DIAS_ATRAS_PRIMERA_VEZ + ' días.');
}

/* ===================== LO QUE CORRE SOLO ===================== */

// Google da un "token" para pedir solo lo que cambió desde la vez anterior.
const PROP_SYNC = 'syncToken';

function revisarAgenda() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    const props = PropertiesService.getScriptProperties();
    let token = props.getProperty(PROP_SYNC);
    let res;
    try {
      res = leerCambios(token);
    } catch (e) {
      // Token vencido (Google los vence a las semanas): se arranca de nuevo.
      if (token && /410|sync token|fullSyncRequired/i.test(e.message)) {
        token = null;
        res = leerCambios(null);
      } else throw e;
    }
    const eventos = res.items.map(aEvento).filter(Boolean);
    for (let i = 0; i < eventos.length; i += 200) {
      const r = enviar(eventos.slice(i, i + 200));
      if (r.nuevas || r.cambiadas || r.canceladas || r.grabaciones) Logger.log('Agenda: ' + JSON.stringify(r));
      if (r.errores && r.errores.length) Logger.log('Errores: ' + r.errores.join(' | '));
    }
    // Recién cuando la Matrix recibió todo: si falla, la próxima vuelta lo
    // vuelve a mandar (la Matrix ignora lo que ya tiene).
    props.setProperty(PROP_SYNC, res.nextSyncToken);
  } catch (err) {
    Logger.log('Agenda: ' + err.message);
  }
  // Aparte: si la agenda falla, el situacional igual se revisa (y al revés).
  try { revisarSituacional(); } catch (err) { Logger.log('Situacional: ' + err.message); }
  lock.releaseLock();
}

/* ---------- Formulario situacional ---------- */

// El número cambia cuando cambia lo que se manda (ahora la fila, para el
// link): la primera vuelta vuelve a mandar las últimas dos semanas y completa
// el link de quien ya estaba tildado.
const PROP_SITUACIONAL = 'situacionalDesde3';

// Manda las respuestas que entraron desde la vuelta anterior: mail (lo pide
// el formulario), nombre y hora. La Matrix tilda a quien corresponda.
function revisarSituacional() {
  if (!FORM_SITUACIONAL) return;
  const props = PropertiesService.getScriptProperties();
  const desde = new Date(Number(props.getProperty(PROP_SITUACIONAL) || (Date.now() - DIAS_ATRAS_PRIMERA_VEZ * 86400000)));
  const hasta = Date.now();
  const form = FormApp.openById(FORM_SITUACIONAL);
  const resps = form.getResponses(desde);
  if (resps.length) {
    // Fila en la planilla de respuestas: la respuesta n (en orden) va en la fila n+1.
    const orden = {};
    form.getResponses().forEach((r, i) => { orden[r.getId()] = i + 2; });
    const lista = resps.map(r => {
      const nombre = r.getItemResponses().find(i => /nombre/i.test(i.getItem().getTitle()));
      return {
        email: r.getRespondentEmail() || '',
        nombre: nombre ? String(nombre.getResponse()) : '',
        enviado_at: r.getTimestamp().toISOString(),
        fila: orden[r.getId()], // para el link "Ver situacional" de la Matrix
      };
    });
    const res = pedir(API_SITUACIONAL, { respuestas: lista });
    if (res.marcadas || res.sin_persona) Logger.log('Situacional: ' + JSON.stringify(res));
  }
  // Recién después de que la Matrix las recibió.
  props.setProperty(PROP_SITUACIONAL, String(hasta));
}

function pedir(url, cuerpo) {
  const r = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(cuerpo),
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
  });
  let json = {};
  try { json = JSON.parse(r.getContentText()); } catch (e) {}
  if (r.getResponseCode() >= 300) throw new Error('La Matrix contestó: ' + (json.error || ('HTTP ' + r.getResponseCode())));
  return json;
}

function leerCambios(token) {
  const items = [];
  let pagina = null, next = null;
  do {
    const op = { showDeleted: true, singleEvents: true, maxResults: 250 };
    if (token) op.syncToken = token;
    else op.timeMin = new Date(Date.now() - DIAS_ATRAS_PRIMERA_VEZ * 86400000).toISOString();
    if (pagina) op.pageToken = pagina;
    const r = Calendar.Events.list('primary', op);
    (r.items || []).forEach(e => items.push(e));
    pagina = r.nextPageToken;
    next = r.nextSyncToken;
  } while (pagina);
  return { items: items, nextSyncToken: next };
}

// Del evento solo sale el id, la hora, el mail y nombre de quien reservó
// (para encontrar a la persona) y el link de la grabación si Meet ya la
// adjuntó. Nada de la descripción.
function aEvento(e) {
  const yo = Session.getEffectiveUser().getEmail().toLowerCase();
  if (e.status === 'cancelled') return { id: e.id, cancelado: true };
  if (!TITULO.test(e.summary || '')) return null;
  const otros = (e.attendees || []).filter(a => !a.self && !a.organizer && !a.resource && (a.email || '').toLowerCase() !== yo);
  if (!otros.length) return null;
  // Si quien reservó rechazó la invitación, cuenta como cancelada.
  if (otros.every(a => a.responseStatus === 'declined')) return { id: e.id, cancelado: true };
  const inicio = e.start && (e.start.dateTime || e.start.date);
  if (!inicio) return null;
  // Meet adjunta la grabación (video) y las notas de Gemini (doc): solo el video.
  const video = (e.attachments || []).find(a => /^video\//.test(a.mimeType || '') && a.fileUrl);
  return {
    id: e.id,
    inicio: inicio,
    invitados: otros.map(a => ({ email: a.email || '', nombre: a.displayName || '' })),
    grabacion: video ? video.fileUrl : undefined,
  };
}

function enviar(eventos) {
  return pedir(API, { eventos: eventos });
}
