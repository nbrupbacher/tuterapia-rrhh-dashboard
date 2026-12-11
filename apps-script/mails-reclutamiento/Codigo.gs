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
 * Textos y diseño: los del código de Talent (Codigo_AR_final) y la propuesta
 * de Uruguay aprobada. No cambiar la redacción sin pasar por Talent.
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

const NOMBRE_REMITENTE = "Tu Terapia";

const ASUNTO_PROPUESTA = "Propuesta Tu Terapia";
// "Agendá tu meet" va como respuesta a la propuesta. Si el hilo no aparece,
// sale nuevo con el mismo asunto para que la persona lo reconozca.
const ASUNTO_AGENDA_UY = ASUNTO_PROPUESTA;
const ASUNTO_PROXIMOS = "Próximo paso en el proceso de selección - Tu Terapia";
const ASUNTO_ULTIMOS = "Últimos pasos para formar parte de Tu Terapia";
const ASUNTO_CONTRATO = "Contrato - Tu Terapia";
const ASUNTO_COMIENZA = "Comienza la experiencia Tu Terapia";
const ASUNTO_DEVOLUCION = "Devolución del Proceso Tu Terapia";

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
    linkSituacional: 'https://docs.google.com/forms/d/e/1FAIpQLSepRQEVlrL5OkDtQVBUQ9J3DKximTFp2q4vWd7X_NI5eQkzkA/viewform',
    linkForm1Perfil: 'https://docs.google.com/forms/d/e/1FAIpQLSeXD_Fh6bgaeHUGkWLNajTwbrw8fQrSXD6aSfTSjdmhleHctA/viewform',
    linkForm2Especialidades: 'https://docs.google.com/forms/d/e/1FAIpQLScdK2ItV6VLN8k9LeHc6J9-v2yh4o5ceunabIZHnmCAz1Q86w/viewform',
    wppPais: 'https://chat.whatsapp.com/CivMY7vea8Q2OBhcdqH1L0',
    wppComunic: 'https://chat.whatsapp.com/Jd9fYAdOvlL3Mn3uWDiaA2',
    asistente: 'https://chatbotpsic.vercel.app/',
    teamLeader: 'Melisa Aguirre',
    teamLeaderTel: '+54 9 11 5606-2380',
    // Aviso del mail de Contrato: la matrícula nacional/provincial es de Argentina.
    notaMatricula: 'En caso de tener únicamente matrícula nacional o provincial, completá <b>ambos espacios</b> del contrato con la misma matrícula.',
  },
  UY: {
    paisNombre: 'Uruguay',
    // Situacional y Especializaciones son un solo form para los dos países
    // (las respuestas tienen columna País), por eso van los mismos links que AR.
    linkSituacional: 'https://docs.google.com/forms/d/e/1FAIpQLSepRQEVlrL5OkDtQVBUQ9J3DKximTFp2q4vWd7X_NI5eQkzkA/viewform',
    // Info Plataforma tiene planilla por país: no sabemos si el form 1 también.
    linkForm1Perfil: 'COMPLETAR',
    linkForm2Especialidades: 'https://docs.google.com/forms/d/e/1FAIpQLScdK2ItV6VLN8k9LeHc6J9-v2yh4o5ceunabIZHnmCAz1Q86w/viewform',
    wppPais: 'COMPLETAR',
    // El de comunicaciones es de los tres países: es el mismo grupo.
    wppComunic: 'https://chat.whatsapp.com/Jd9fYAdOvlL3Mn3uWDiaA2',
    asistente: 'https://chatbotpsic.vercel.app/',
    teamLeader: 'COMPLETAR',
    teamLeaderTel: 'COMPLETAR',
    // Si en Uruguay no aplica, dejar '' y el recuadro no aparece.
    notaMatricula: 'COMPLETAR',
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
    default:           return { error: 'Tipo de mail desconocido: ' + m.tipo };
  }
}

function tiposDelPais() {
  const tipos = ['propuesta', 'proximo', 'ultimos', 'tyc', 'comienza', 'devolucion'];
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
// Copiados del código de Talent tal cual. Lo único nuevo: el beneficio de
// consultorios en la propuesta de AR, los dos mails de Uruguay y que lo que
// cambia por país sale de CONF.

function stepperHtml(actual) {
  const pasos = ["Aplicación", "Propuesta", "Evaluación", "Ingreso", "Onboarding"];
  let celdas = "";
  pasos.forEach((p, i) => {
    let circ, lab;
    if (i < actual) {
      circ = '<div style="width:26px;height:26px;border-radius:50%;background:#6aa368;color:#fff;font-size:15px;line-height:26px;text-align:center;margin:0 auto 6px;">&#10003;</div>';
      lab = '#6aa368';
    } else if (i === actual) {
      circ = '<div style="width:26px;height:26px;border-radius:50%;background:#2e5d45;border:3px solid #cfe3d4;margin:0 auto 6px;"></div>';
      lab = '#2e5d45';
    } else {
      circ = '<div style="width:26px;height:26px;border-radius:50%;background:#fff;border:2px solid #c9ddc6;margin:0 auto 6px;"></div>';
      lab = '#a9b8b1';
    }
    celdas += '<td style="text-align:center;font-size:11px;font-weight:bold;color:' + lab + ';padding:0 2px;">' + circ + p + '</td>';
  });
  return '<div style="background:#eef5ea;padding:16px 6px;"><table width="100%"><tr>' + celdas + '</tr></table></div>';
}

function cuerpoPropuesta(primerNombre, linkAgenda) {
  const hola = primerNombre ? "Hola <b>" + primerNombre + "</b>, ¿cómo estás?" : "Hola, ¿cómo estás?";
  return `
<div style="margin:0;padding:0;background:#f3f4f2;font-family:Arial,Helvetica,sans-serif;color:#2b332e;">
 <div style="max-width:600px;margin:0 auto;background:#ffffff;">
  <div style="background:#8cbf84;padding:22px 28px;color:#ffffff;">
   <table width="100%"><tr>
    <td style="font-size:22px;font-weight:bold;">tuterapia</td>
    <td align="right" style="font-size:12px;letter-spacing:1px;">EQUIPO DE TALENT</td>
   </tr></table>
  </div>
  ${stepperHtml(1)}
  <div style="padding:28px;">
   <p style="font-size:16px;margin:0 0 16px;">${hola}</p>
   <p style="font-size:15px;line-height:1.6;margin:0 0 14px;">Qué bueno que hayas completado el formulario y que cumplas con los requisitos para sumarte al staff de la plataforma más grande de psicólogos clínicos de Latinoamérica.</p>
   <p style="font-size:15px;line-height:1.6;margin:0 0 22px;">Quería contarte cómo funciona esto en la práctica, para que puedas evaluar si te interesa avanzar.</p>

   <p style="font-size:12px;letter-spacing:1px;color:#6aa368;font-weight:bold;margin:0 0 10px;">LO QUE TENÉS AL SUMARTE</p>
   <div style="background:#f3f8f0;border-radius:10px;padding:16px 20px;font-size:14px;line-height:1.8;margin:0 0 10px;">
    · <b>Pacientes que llegan a vos</b>, sin necesidad de invertir en marketing personal.<br>
    · <b>Supervisiones grupales mensuales</b> en TCC, Psicoanálisis, Integrativa y Gestalt / Psicología Positiva.<br>
    · <b>Clinical Lab quincenal</b> para presentar casos e intercambiar con colegas.<br>
    · <b>Espacio mensual de autocuidado</b> para hablar entre colegas de esas cosas que no se suelen hablar.<br>
    · <b>Descuentos en formación continua</b> con instituciones por convenio.<br>
    · <b>10% off en la plataforma</b> para tu proceso terapéutico o supervisión individual.<br>
    · <b>Comunidad de colegas</b> en grupos por país, con dinámicas mensuales.<br>
    · <b>Descuentos en alquiler de consultorios</b>, para que puedas atender de forma presencial sin los costos habituales.
   </div>
   <p style="font-size:13px;font-style:italic;color:#8a9a8f;line-height:1.5;margin:0 0 24px;">Y seguimos sumando: continuamente cerramos nuevos convenios y espacios para el staff.</p>

   <p style="font-size:12px;letter-spacing:1px;color:#6aa368;font-weight:bold;margin:0 0 10px;">¿CUÁNTO PODÉS GANAR?</p>
   <p style="font-size:14px;line-height:1.6;margin:0 0 12px;">Los honorarios por sesión son:</p>
   <div style="border:1px solid #e3e9e4;border-left:4px solid #86be7a;border-radius:8px;padding:12px 16px;margin:0 0 8px;font-size:14px;">Online · <b>$19.500 pesos argentinos</b> <span style="color:#8a9a8f;">(IVA incl.)</span></div>
   <div style="border:1px solid #e3e9e4;border-left:4px solid #86be7a;border-radius:8px;padding:12px 16px;margin:0 0 8px;font-size:14px;">Presencial · <b>$30.000 pesos argentinos</b> <span style="color:#8a9a8f;">(IVA incl.)</span></div>
   <div style="border:1px solid #e3e9e4;border-left:4px solid #86be7a;border-radius:8px;padding:12px 16px;margin:0 0 6px;font-size:14px;">Desde el exterior · <b>$25.000 pesos argentinos</b> <span style="color:#8a9a8f;">(IVA incl.)</span></div>
   <p style="font-size:12px;font-style:italic;color:#8a9a8f;margin:0 0 22px;">Los honorarios se actualizan en el tarifario.</p>

   <p style="font-size:14px;line-height:1.6;margin:0 0 14px;">Para darte una idea del arranque, así pueden ser tus primeros tres meses en Tu Terapia. Tené en cuenta que son <b>promedios de los distintos valores según la modalidad de consulta</b> — muchos psicólogos superan estos números:</p>

   <table width="100%" style="border-collapse:collapse;font-size:13px;margin:0 0 6px;">
    <tr style="background:#223a30;color:#ffffff;">
     <td style="padding:10px 12px;">ESCENARIO</td>
     <td style="padding:10px 6px;text-align:center;">MES 1</td>
     <td style="padding:10px 6px;text-align:center;">MES 2</td>
     <td style="padding:10px 6px;text-align:center;">MES 3</td>
    </tr>
    <tr style="background:#f7faf6;">
     <td style="padding:12px;border-bottom:1px solid #e6ece7;"><b>&#127793; Tranquilo</b><br><span style="color:#8a9a8f;font-size:11px;">menos de 15 hs semanales disponibles · online</span></td>
     <td style="padding:12px 6px;text-align:center;border-bottom:1px solid #e6ece7;">1 ses<br><b>$21.250</b></td>
     <td style="padding:12px 6px;text-align:center;border-bottom:1px solid #e6ece7;">4 ses<br><b>$85.000</b></td>
     <td style="padding:12px 6px;text-align:center;border-bottom:1px solid #e6ece7;">6 ses<br><b>$127.500</b></td>
    </tr>
    <tr>
     <td style="padding:12px;border-bottom:1px solid #e6ece7;"><b>&#11088; Estándar</b><br><span style="color:#8a9a8f;font-size:11px;">15 a 20 hs semanales disponibles · online y presencial</span></td>
     <td style="padding:12px 6px;text-align:center;border-bottom:1px solid #e6ece7;">2 ses<br><b>$42.500</b></td>
     <td style="padding:12px 6px;text-align:center;border-bottom:1px solid #e6ece7;">7 ses<br><b>$148.750</b></td>
     <td style="padding:12px 6px;text-align:center;border-bottom:1px solid #e6ece7;">12 ses<br><b>$255.000</b></td>
    </tr>
    <tr style="background:#f7faf6;">
     <td style="padding:12px;"><b>&#127807; Activo</b><br><span style="color:#8a9a8f;font-size:11px;">20 hs o más disponibles · online y presencial</span></td>
     <td style="padding:12px 6px;text-align:center;">4 ses<br><b>$85.000</b></td>
     <td style="padding:12px 6px;text-align:center;">14 ses<br><b>$297.500</b></td>
     <td style="padding:12px 6px;text-align:center;">20 ses<br><b>$425.000</b></td>
    </tr>
   </table>
   <p style="font-size:12px;font-style:italic;color:#8a9a8f;margin:0 0 20px;">Estimación basada en mix de modalidades. Valores en pesos argentinos.</p>

   <p style="font-size:14px;line-height:1.6;margin:0 0 20px;">El primer mes suele ser más lento — es el período de activación del perfil. A partir del segundo, la agenda empieza a moverse de verdad.</p>

   <div style="background:#fbf6e9;border-left:4px solid #e6c56a;border-radius:8px;padding:16px 18px;font-size:14px;line-height:1.6;margin:0 0 24px;">
    El escenario en el que te ubiques depende de vos, no de la suerte. Los psicólogos que arrancan más rápido tienen algunas cosas en común: cargan 20 horas o más de disponibilidad, ofrecen atención online y presencial, responden rápido a los potenciales pacientes y mantienen su perfil siempre actualizado.
   </div>

   <p style="font-size:15px;line-height:1.6;margin:0 0 18px;">Si la propuesta te interesa y querés continuar con el proceso de selección, podés agendar tu entrevista directamente acá: <a href="${linkAgenda}" style="color:#4f8e7f;font-weight:bold;">agendar entrevista</a>. Si por algún motivo necesitás reprogramarla, te pedimos que la canceles desde el calendario y nos escribas para contarnos el motivo, con un mínimo de 24 horas de anticipación.</p>
   <p style="font-size:15px;line-height:1.6;margin:0 0 24px;">En la confirmación de la reserva hay información importante para que leas antes de la entrevista.</p>

   <p style="font-size:15px;margin:0 0 2px;">Saludos,</p>
   <p style="font-size:15px;margin:0;"><b style="color:#2e5d45;">Equipo de Talent</b><br><span style="color:#8a9a8f;">Tu Terapia</span></p>
  </div>
  <div style="background:#223a30;color:#cdd8cf;text-align:center;font-size:12px;padding:14px;">Este mail es parte del proceso de selección de Tu Terapia</div>
 </div>
</div>`;
}

function cuerpoProximos(primerNombre) {
  const hola = primerNombre ? "¡Hola, " + primerNombre + "! &#127881;" : "¡Hola! &#127881;";
  const c = CONF[PAIS];
  return `
<div style="margin:0;padding:0;background:#f3f4f2;font-family:Arial,Helvetica,sans-serif;color:#2b332e;">
 <div style="max-width:600px;margin:0 auto;background:#ffffff;">
  <div style="background:#8cbf84;padding:22px 28px;color:#ffffff;">
   <table width="100%"><tr>
    <td style="font-size:22px;font-weight:bold;">tuterapia</td>
    <td align="right" style="font-size:12px;letter-spacing:1px;">EQUIPO DE TALENT</td>
   </tr></table>
  </div>
  ${stepperHtml(2)}
  <div style="padding:28px;">
   <p style="font-size:16px;margin:0 0 16px;">${hola}</p>
   <p style="font-size:15px;line-height:1.6;margin:0 0 22px;">Muy buenas noticias — avanzás a la siguiente etapa del proceso de selección de Tu Terapia.</p>
   <hr style="border:none;border-top:1px solid #ececec;margin:0 0 22px;">
   <p style="font-size:12px;letter-spacing:1px;color:#6aa368;font-weight:bold;margin:0 0 10px;">FORMULARIO SITUACIONAL</p>
   <p style="font-size:15px;line-height:1.6;margin:0 0 18px;">El próximo paso es completar un breve formulario de preguntas situacionales. Nos ayuda a conocerte mejor y entender tu forma de trabajar y pensar clínicamente.</p>
   <div style="background:#fbf6e9;border-left:4px solid #e6c56a;border-radius:8px;padding:14px 18px;font-size:14px;line-height:1.6;margin:0 0 24px;">Es importante que lo completes dentro del <b>próximo día hábil</b> para no perder el lugar en el proceso.</div>
   <div style="text-align:center;margin:0 0 24px;">
    <a href="${c.linkSituacional}" style="display:inline-block;background:#86be7a;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:14px 30px;border-radius:8px;">Completar formulario situacional</a>
   </div>
   <hr style="border:none;border-top:1px solid #ececec;margin:0 0 18px;">
   <p style="font-size:15px;line-height:1.6;margin:0 0 18px;">Cualquier duda respondé este mail.</p>
   <p style="font-size:15px;margin:0 0 2px;">Saludos,</p>
   <p style="font-size:15px;margin:0;"><b style="color:#2e5d45;">Equipo de Talent</b><br><span style="color:#8a9a8f;">Tu Terapia</span></p>
  </div>
  <div style="background:#223a30;color:#cdd8cf;text-align:center;font-size:12px;padding:14px;">Este mail es parte del proceso de selección de Tu Terapia</div>
 </div>
</div>`;
}

function cuerpoUltimos(primerNombre) {
  const hola = primerNombre ? "¡Hola, " + primerNombre + "! &#127881;" : "¡Hola! &#127881;";
  const c = CONF[PAIS];
  return `
<div style="margin:0;padding:0;background:#f3f4f2;font-family:Arial,Helvetica,sans-serif;color:#2b332e;">
 <div style="max-width:600px;margin:0 auto;background:#ffffff;">
  <div style="background:#8cbf84;padding:22px 28px;color:#ffffff;">
   <table width="100%"><tr>
    <td style="font-size:22px;font-weight:bold;">tuterapia</td>
    <td align="right" style="font-size:12px;letter-spacing:1px;">EQUIPO DE TALENT</td>
   </tr></table>
  </div>
  ${stepperHtml(3)}
  <div style="padding:28px;">
   <p style="font-size:16px;margin:0 0 16px;">${hola}</p>
   <p style="font-size:15px;line-height:1.6;margin:0 0 22px;">Nos encantó tu perfil y queremos que avances en el proceso de selección de Tu Terapia. Solo quedan dos pasos para formalizar tu incorporación al equipo.</p>
   <hr style="border:none;border-top:1px solid #ececec;margin:0 0 22px;">

   <table width="100%" style="margin:0 0 22px;"><tr>
    <td valign="top" style="width:34px;"><div style="width:26px;height:26px;border-radius:50%;background:#6aa368;color:#fff;text-align:center;line-height:26px;font-size:14px;font-weight:bold;">1</div></td>
    <td>
     <p style="font-size:16px;font-weight:bold;color:#2e5d45;margin:0 0 8px;">Completá estos formularios</p>
     <p style="font-size:14px;line-height:1.6;margin:0 0 12px;">Te van a tomar aproximadamente 15 minutos. Es importante que los envíes dentro de las próximas <b>24 horas</b>:</p>
     <a href="${c.linkForm1Perfil}" style="display:block;background:#f3f8f0;border-left:3px solid #86be7a;border-radius:6px;padding:12px 16px;margin:0 0 10px;font-size:14px;font-weight:bold;color:#2e5d45;text-decoration:none;">&#128196; Formulario 1 — Datos para tu perfil</a>
     <a href="${c.linkForm2Especialidades}" style="display:block;background:#f3f8f0;border-left:3px solid #86be7a;border-radius:6px;padding:12px 16px;font-size:14px;font-weight:bold;color:#2e5d45;text-decoration:none;">&#128196; Formulario 2 — Especialidades y preferencias clínicas</a>
    </td>
   </tr></table>

   <hr style="border:none;border-top:1px solid #ececec;margin:0 0 22px;">

   <table width="100%" style="margin:0 0 20px;"><tr>
    <td valign="top" style="width:34px;"><div style="width:26px;height:26px;border-radius:50%;background:#6aa368;color:#fff;text-align:center;line-height:26px;font-size:14px;font-weight:bold;">2</div></td>
    <td>
     <p style="font-size:16px;font-weight:bold;color:#2e5d45;margin:0 0 8px;">Firmá tu contrato digital</p>
     <p style="font-size:14px;line-height:1.6;margin:0;">Una vez que recibamos los formularios y estén correctos, te enviamos un contrato digital para formalizar el vínculo — todo es online, no necesitás firmar a mano. El contrato tiene que estar firmado dentro de las <b>48 horas</b> de recibirlo.</p>
    </td>
   </tr></table>

   <div style="background:#fbf6e9;border-left:4px solid #e6c56a;border-radius:8px;padding:12px 16px;font-size:13px;line-height:1.6;color:#5a5338;margin:0 0 24px;">&#128161; Te recomendamos revisar la carpeta de <b>Spam</b>, a veces el contrato puede llegar ahí.</div>

   <p style="font-size:15px;line-height:1.6;margin:0 0 18px;">Quedamos atentos, cualquier duda respondé este mail.</p>
   <p style="font-size:15px;margin:0 0 2px;">Saludos,</p>
   <p style="font-size:15px;margin:0;"><b style="color:#2e5d45;">Equipo de Talent</b><br><span style="color:#8a9a8f;">Tu Terapia</span></p>
  </div>
  <div style="background:#223a30;color:#cdd8cf;text-align:center;font-size:12px;padding:14px;">Este mail es parte del proceso de selección de Tu Terapia</div>
 </div>
</div>`;
}

function cuerpoContrato(primerNombre) {
  const hola = primerNombre ? "¡Hola, " + primerNombre + "! &#127881;" : "¡Hola! &#127881;";
  const c = CONF[PAIS];
  // Sin nota para el país, el recuadro no va.
  const nota = c.notaMatricula
    ? '<div style="background:#fbf6e9;border-left:4px solid #e6c56a;border-radius:8px;padding:12px 16px;font-size:14px;line-height:1.6;color:#5a5338;margin:0 0 24px;">' + c.notaMatricula + '</div>'
    : '';
  return `
<div style="margin:0;padding:0;background:#f3f4f2;font-family:Arial,Helvetica,sans-serif;color:#2b332e;">
 <div style="max-width:600px;margin:0 auto;background:#ffffff;">
  <div style="background:#8cbf84;padding:22px 28px;color:#ffffff;">
   <table width="100%"><tr>
    <td style="font-size:22px;font-weight:bold;">tuterapia</td>
    <td align="right" style="font-size:12px;letter-spacing:1px;">EQUIPO DE TALENT</td>
   </tr></table>
  </div>
  ${stepperHtml(3)}
  <div style="padding:28px;">
   <p style="font-size:16px;margin:0 0 16px;">${hola}</p>
   <p style="font-size:15px;line-height:1.6;margin:0 0 22px;">Recibimos tus formularios correctamente — ya estás muy cerca de formar parte del equipo.</p>
   <hr style="border:none;border-top:1px solid #ececec;margin:0 0 22px;">
   <p style="font-size:12px;letter-spacing:1px;color:#6aa368;font-weight:bold;margin:0 0 10px;">TU CONTRATO ESTÁ EN CAMINO</p>
   <p style="font-size:15px;line-height:1.6;margin:0 0 16px;">En el transcurso del día te vamos a enviar el contrato digital para que lo firmes. Recordá que una vez recibido tenés <b>48 horas</b> para firmarlo.</p>
   <p style="font-size:15px;line-height:1.6;margin:0 0 20px;">Una vez firmado el contrato, los ingresos se realizan la última semana del mes. Dependiendo de cómo caiga el calendario, te vamos a contactar en esos días para enviarte todo lo que necesités para arrancar.</p>
   <div style="background:#fbf6e9;border-left:4px solid #e6c56a;border-radius:8px;padding:12px 16px;font-size:14px;line-height:1.6;color:#5a5338;margin:0 0 12px;">&#128161; Te recomendamos revisar la carpeta de <b>Spam</b>, a veces el contrato puede llegar ahí.</div>
   ${nota}
   <hr style="border:none;border-top:1px solid #ececec;margin:0 0 18px;">
   <p style="font-size:15px;line-height:1.6;margin:0 0 18px;">Cualquier duda respondé este mail.</p>
   <p style="font-size:15px;margin:0 0 2px;">Saludos,</p>
   <p style="font-size:15px;margin:0;"><b style="color:#2e5d45;">Equipo de Talent</b><br><span style="color:#8a9a8f;">Tu Terapia</span></p>
  </div>
  <div style="background:#223a30;color:#cdd8cf;text-align:center;font-size:12px;padding:14px;">Este mail es parte del proceso de selección de Tu Terapia</div>
 </div>
</div>`;
}

function cuerpoComienza(primerNombre) {
  const hola = primerNombre ? "¡Hola, " + primerNombre + "! &#127881;" : "¡Hola! &#127881;";
  const c = CONF[PAIS];
  return `
<div style="margin:0;padding:0;background:#f3f4f2;font-family:Arial,Helvetica,sans-serif;color:#2b332e;">
 <div style="max-width:600px;margin:0 auto;background:#ffffff;">
  <div style="background:#8cbf84;padding:22px 28px;color:#ffffff;">
   <table width="100%"><tr>
    <td style="font-size:22px;font-weight:bold;">tuterapia</td>
    <td align="right" style="font-size:12px;letter-spacing:1px;">EQUIPO DE TALENT</td>
   </tr></table>
  </div>
  ${stepperHtml(4)}
  <div style="padding:28px;">
   <p style="font-size:16px;margin:0 0 16px;">${hola}</p>
   <p style="font-size:15px;line-height:1.6;margin:0 0 10px;">Recibimos el contrato firmado — <b>¡ya sos parte de la comunidad Tu Terapia!</b></p>
   <p style="font-size:15px;line-height:1.6;margin:0 0 22px;">Solo quedan algunos pasos para arrancar tu experiencia completa.</p>
   <hr style="border:none;border-top:1px solid #ececec;margin:0 0 22px;">

   <table width="100%" style="margin:0 0 22px;"><tr>
    <td valign="top" style="width:34px;"><div style="width:26px;height:26px;border-radius:50%;background:#6aa368;color:#fff;text-align:center;line-height:26px;font-size:14px;font-weight:bold;">1</div></td>
    <td>
     <p style="font-size:16px;font-weight:bold;color:#2e5d45;margin:0 0 8px;">Sumate a los grupos de WhatsApp</p>
     <p style="font-size:14px;line-height:1.6;margin:0 0 12px;">Es fundamental que te unas a los dos — cada uno cumple un rol clave en tu integración:</p>
     <div style="background:#f3f8f0;border-left:3px solid #86be7a;border-radius:6px;padding:12px 16px;margin:0 0 10px;">
      <p style="font-size:14px;font-weight:bold;margin:0 0 4px;">Grupo de tu país</p>
      <p style="font-size:13px;color:#4c5a56;margin:0 0 8px;">Comunidad local, derivaciones y novedades importantes.</p>
      <a href="${c.wppPais}" style="font-size:14px;color:#4f8e7f;font-weight:bold;text-decoration:none;">&rarr; Entrar al grupo</a>
     </div>
     <div style="background:#f3f8f0;border-left:3px solid #86be7a;border-radius:6px;padding:12px 16px;">
      <p style="font-size:14px;font-weight:bold;margin:0 0 4px;">Grupo de comunicaciones</p>
      <p style="font-size:13px;color:#4c5a56;margin:0 0 8px;">Comunidad de los tres países. Caro, nuestra Head of Clinical, comparte información importante para todos.</p>
      <a href="${c.wppComunic}" style="font-size:14px;color:#4f8e7f;font-weight:bold;text-decoration:none;">&rarr; Entrar al grupo</a>
     </div>
    </td>
   </tr></table>

   <hr style="border:none;border-top:1px solid #ececec;margin:0 0 22px;">

   <table width="100%" style="margin:0 0 20px;"><tr>
    <td valign="top" style="width:34px;"><div style="width:26px;height:26px;border-radius:50%;background:#6aa368;color:#fff;text-align:center;line-height:26px;font-size:14px;font-weight:bold;">2</div></td>
    <td>
     <p style="font-size:16px;font-weight:bold;color:#2e5d45;margin:0 0 8px;">Tu primer paso en la plataforma: el Asistente Virtual</p>
     <p style="font-size:14px;line-height:1.6;margin:0 0 12px;">El Asistente Virtual es tu guía de ingreso. Lo primero que tenés que hacer al unirte es usar el Asistente Virtual para conocer cómo funciona la plataforma, optimizar tu perfil y arrancar con seguridad.</p>
     <p style="font-size:14px;line-height:1.6;margin:0 0 10px;">Para empezar, entrá al asistente y copiá este mensaje:</p>
     <div style="background:#eef1f0;border-left:3px solid #8a9a8f;border-radius:6px;padding:12px 16px;font-style:italic;font-size:13px;color:#4c5a56;margin:0 0 16px;">"Hola, soy nuevo/a en Tu Terapia y necesito que me guíes en el uso de mi perfil y todo lo que sea necesario para comenzar. Soy de ${c.paisNombre}."</div>
     <div style="text-align:center;margin:0 0 16px;">
      <a href="${c.asistente}" style="display:inline-block;background:#5b8f7f;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:12px 26px;border-radius:8px;">Ir al Asistente Virtual</a>
     </div>
     <div style="background:#fbf6e9;border-left:4px solid #e6c56a;border-radius:8px;padding:12px 16px;font-size:13px;line-height:1.6;color:#5a5338;">&#128161; El usuario y contraseña para acceder los encontrás en la <b>descripción de los grupos de WhatsApp</b> — junto con el tarifario de honorarios y el Linktree donde están los protocolos y más recursos.</div>
    </td>
   </tr></table>

   <hr style="border:none;border-top:1px solid #ececec;margin:0 0 18px;">
   <p style="font-size:14px;font-weight:bold;color:#2e5d45;margin:0 0 4px;">Tu Team Leader</p>
   <p style="font-size:14px;line-height:1.6;margin:0 0 18px;">Para consultas por privado contás con <b>${c.teamLeader}</b> — podés escribirle al <b>${c.teamLeaderTel}</b>.</p>
   <p style="font-size:15px;margin:0 0 2px;">¡Te damos la bienvenida al equipo!</p>
   <p style="font-size:15px;margin:0;"><b style="color:#2e5d45;">Equipo de Talent</b><br><span style="color:#8a9a8f;">Tu Terapia</span></p>
  </div>
  <div style="background:#223a30;color:#cdd8cf;text-align:center;font-size:12px;padding:14px;">Este mail es parte del proceso de selección de Tu Terapia</div>
 </div>
</div>`;
}

function cuerpoDevolucion(primerNombre) {
  const hola = primerNombre ? "Hola <b>" + primerNombre + "</b>, ¿cómo estás?" : "Hola, ¿cómo estás?";
  return `
<div style="margin:0;padding:0;background:#f3f4f2;font-family:Arial,Helvetica,sans-serif;color:#2b332e;">
 <div style="max-width:600px;margin:0 auto;background:#ffffff;">
  <div style="background:#8cbf84;padding:22px 28px;color:#ffffff;">
   <table width="100%"><tr>
    <td style="font-size:22px;font-weight:bold;">tuterapia</td>
    <td align="right" style="font-size:12px;letter-spacing:1px;">EQUIPO DE TALENT</td>
   </tr></table>
  </div>
  <div style="padding:28px;">
   <p style="font-size:16px;margin:0 0 16px;">${hola}</p>
   <p style="font-size:15px;line-height:1.6;margin:0 0 20px;">Antes que nada, gracias por el tiempo y la dedicación que pusiste en este proceso. Sabemos que completar un formulario, grabarte y venir a una entrevista implica un esfuerzo real, y eso lo valoramos.</p>
   <hr style="border:none;border-top:1px solid #ececec;margin:0 0 20px;">
   <div style="background:#eef1f0;border-radius:10px;padding:18px 20px;font-size:15px;line-height:1.6;margin:0 0 20px;color:#3a4742;">
    En esta oportunidad, hemos decidido avanzar con otros perfiles. No es una evaluación de tu trayectoria ni de tu valor como profesional — es simplemente el resultado de la búsqueda en este momento.<br><br>
    Te alentamos a seguir construyendo ese camino.
   </div>
   <hr style="border:none;border-top:1px solid #ececec;margin:0 0 20px;">
   <p style="font-size:15px;line-height:1.6;margin:0 0 18px;">Muchas gracias por tu confianza en Tu Terapia. ¡Mucho éxito!</p>
   <p style="font-size:15px;margin:0 0 2px;">Saludos,</p>
   <p style="font-size:15px;margin:0;"><b style="color:#2e5d45;">Equipo de Talent</b></p>
  </div>
  <div style="background:#223a30;color:#cdd8cf;text-align:center;font-size:12px;padding:14px;">Este mail es parte del proceso de selección de Tu Terapia</div>
 </div>
</div>`;
}

// Propuesta de Uruguay: sin link de agenda, pide antes el comprobante de DGI.
function cuerpoPropuestaUY(primerNombre) {
  const hola = primerNombre ? "Hola <b>" + primerNombre + "</b>, ¿cómo estás?" : "Hola, ¿cómo estás?";
  return `
<div style="margin:0;padding:0;background:#f3f4f2;font-family:Arial,Helvetica,sans-serif;color:#2b332e;">
 <div style="max-width:600px;margin:0 auto;background:#ffffff;">
  <div style="background:#8cbf84;padding:22px 28px;color:#ffffff;">
   <table width="100%"><tr>
    <td style="font-size:22px;font-weight:bold;">tuterapia</td>
    <td align="right" style="font-size:12px;letter-spacing:1px;">EQUIPO DE TALENT</td>
   </tr></table>
  </div>
  ${stepperHtml(1)}
  <div style="padding:28px;">
   <p style="font-size:16px;margin:0 0 16px;">${hola}</p>
   <p style="font-size:15px;line-height:1.6;margin:0 0 14px;">Qué bueno que hayas completado el formulario y que cumplas con los requisitos para sumarte al staff de la plataforma más grande de psicólogos clínicos de Latinoamérica.</p>
   <p style="font-size:15px;line-height:1.6;margin:0 0 22px;">Quería contarte cómo funciona esto en la práctica, para que puedas evaluar si te interesa avanzar.</p>

   <p style="font-size:12px;letter-spacing:1px;color:#6aa368;font-weight:bold;margin:0 0 10px;">LO QUE TENÉS AL SUMARTE</p>
   <div style="background:#f3f8f0;border-radius:10px;padding:16px 20px;font-size:14px;line-height:1.8;margin:0 0 10px;">
    · <b>Pacientes que llegan a vos</b>, sin necesidad de invertir en marketing personal.<br>
    · <b>Supervisiones grupales mensuales</b> en TCC, Psicoanálisis, Integrativa y Gestalt / Psicología Positiva.<br>
    · <b>Clinical Lab quincenal</b> para presentar casos e intercambiar con colegas.<br>
    · <b>Espacio mensual de autocuidado</b> para hablar entre colegas de esas cosas que no se suelen hablar.<br>
    · <b>Descuentos en formación continua</b> con instituciones por convenio.<br>
    · <b>10% off en la plataforma</b> para tu proceso terapéutico o supervisión individual.<br>
    · <b>Comunidad de colegas</b> en grupos por país, con dinámicas mensuales.<br>
    · <b>Descuentos en alquiler de consultorios</b> en distintas zonas de Montevideo, para que puedas atender de forma presencial sin los costos habituales.
   </div>
   <p style="font-size:13px;font-style:italic;color:#8a9a8f;line-height:1.5;margin:0 0 24px;">Y seguimos sumando: continuamente cerramos nuevos convenios y espacios para el staff.</p>

   <p style="font-size:12px;letter-spacing:1px;color:#6aa368;font-weight:bold;margin:0 0 10px;">¿CUÁNTO PODÉS GANAR?</p>
   <p style="font-size:14px;line-height:1.6;margin:0 0 12px;">Los honorarios por sesión son:</p>
   <div style="border:1px solid #e3e9e4;border-left:4px solid #86be7a;border-radius:8px;padding:12px 16px;margin:0 0 8px;font-size:14px;">Online · <b>$900 pesos uruguayos</b> <span style="color:#8a9a8f;">(IVA incl.)</span></div>
   <div style="border:1px solid #e3e9e4;border-left:4px solid #86be7a;border-radius:8px;padding:12px 16px;margin:0 0 8px;font-size:14px;">Presencial · <b>$1.100 pesos uruguayos</b> <span style="color:#8a9a8f;">(IVA incl.)</span></div>
   <div style="border:1px solid #e3e9e4;border-left:4px solid #86be7a;border-radius:8px;padding:12px 16px;margin:0 0 6px;font-size:14px;">Desde el exterior · <b>$1.000 pesos uruguayos</b> <span style="color:#8a9a8f;">(IVA incl.)</span></div>
   <p style="font-size:12px;font-style:italic;color:#8a9a8f;margin:0 0 22px;">Los honorarios se mantienen fijos durante todo el año.</p>

   <p style="font-size:14px;line-height:1.6;margin:0 0 14px;">Para darte una idea del arranque, así pueden ser tus primeros tres meses en Tu Terapia. Tené en cuenta que son <b>promedios de los distintos valores según la modalidad de consulta</b> — muchos psicólogos superan estos números:</p>
   <table width="100%" style="border-collapse:collapse;font-size:13px;margin:0 0 6px;">
    <tr style="background:#223a30;color:#ffffff;"><td style="padding:10px 12px;">ESCENARIO</td><td style="padding:10px 6px;text-align:center;">MES 1</td><td style="padding:10px 6px;text-align:center;">MES 2</td><td style="padding:10px 6px;text-align:center;">MES 3</td></tr>
    <tr style="background:#f7faf6;"><td style="padding:12px;border-bottom:1px solid #e6ece7;"><b>&#127793; Tranquilo</b><br><span style="color:#8a9a8f;font-size:11px;">menos de 15 hs semanales disponibles · online</span></td><td style="padding:12px 6px;text-align:center;border-bottom:1px solid #e6ece7;">1 ses<br><b>$1.000</b></td><td style="padding:12px 6px;text-align:center;border-bottom:1px solid #e6ece7;">3 ses<br><b>$3.000</b></td><td style="padding:12px 6px;text-align:center;border-bottom:1px solid #e6ece7;">5 ses<br><b>$5.000</b></td></tr><tr><td style="padding:12px;border-bottom:1px solid #e6ece7;"><b>&#11088; Estándar</b><br><span style="color:#8a9a8f;font-size:11px;">15 a 20 hs semanales disponibles · online y presencial</span></td><td style="padding:12px 6px;text-align:center;border-bottom:1px solid #e6ece7;">1 ses<br><b>$1.000</b></td><td style="padding:12px 6px;text-align:center;border-bottom:1px solid #e6ece7;">5 ses<br><b>$5.000</b></td><td style="padding:12px 6px;text-align:center;border-bottom:1px solid #e6ece7;">10 ses<br><b>$10.000</b></td></tr><tr style="background:#f7faf6;"><td style="padding:12px;"><b>&#128640; Activo</b><br><span style="color:#8a9a8f;font-size:11px;">20 hs semanales disponibles o más · online y presencial</span></td><td style="padding:12px 6px;text-align:center;">3 ses<br><b>$3.000</b></td><td style="padding:12px 6px;text-align:center;">12 ses<br><b>$12.000</b></td><td style="padding:12px 6px;text-align:center;">18 ses<br><b>$18.000</b></td></tr>
   </table>
   <p style="font-size:12px;font-style:italic;color:#8a9a8f;margin:0 0 20px;">Estimación basada en mix de modalidades. Valores en pesos uruguayos.</p>
   <p style="font-size:14px;line-height:1.6;margin:0 0 20px;">El primer mes suele ser más lento — es el período de activación del perfil. A partir del segundo, la agenda empieza a moverse de verdad.</p>
   <div style="background:#fbf6e9;border-left:4px solid #e6c56a;border-radius:8px;padding:16px 18px;font-size:14px;line-height:1.6;margin:0 0 24px;">El escenario en el que te ubiques depende de vos, no de la suerte. Los psicólogos que arrancan más rápido tienen algunas cosas en común: cargan 20 horas o más de disponibilidad, ofrecen atención online y presencial, responden rápido a los potenciales pacientes y mantienen su perfil siempre actualizado.</div>

   <div style="margin:0 0 24px;">
    <p style="font-size:12px;letter-spacing:1px;color:#6aa368;font-weight:bold;margin:0 0 10px;">ANTES DE AGENDAR TU ENTREVISTA</p>
    <div style="background:#f3f8f0;border-radius:10px;padding:16px 20px;font-size:14px;line-height:1.7;">
     Para trabajar con Tu Terapia en Uruguay necesitás tener una <b>empresa unipersonal inscripta en DGI</b>, porque los honorarios se facturan.<br><br>
     Si la propuesta te interesa y querés continuar, <b>respondé este mail adjuntando el comprobante de inscripción de tu unipersonal en DGI</b>. Apenas lo recibamos, te mandamos el link para que agendes tu entrevista.
    </div>
    <p style="font-size:13px;color:#8a9a8f;line-height:1.5;margin:8px 0 0;">Si todavía no la tenés abierta y tenés dudas, escribinos y lo vemos.</p>
   </div>

   <p style="font-size:15px;margin:0 0 2px;">Saludos,</p>
   <p style="font-size:15px;margin:0;"><b style="color:#2e5d45;">Equipo de Talent</b><br><span style="color:#8a9a8f;">Tu Terapia</span></p>
  </div>
  <div style="background:#223a30;color:#cdd8cf;text-align:center;font-size:12px;padding:14px;">Este mail es parte del proceso de selección de Tu Terapia</div>
 </div>
</div>`;
}

// "Agendá tu meet" (Uruguay): sale cuando llega el comprobante, en el hilo de la propuesta.
function cuerpoAgendaUY(primerNombre, linkAgenda) {
  const hola = primerNombre ? "Hola <b>" + primerNombre + "</b>, ¿cómo estás?" : "Hola, ¿cómo estás?";
  return `
<div style="margin:0;padding:0;background:#f3f4f2;font-family:Arial,Helvetica,sans-serif;color:#2b332e;">
 <div style="max-width:600px;margin:0 auto;background:#ffffff;">
  <div style="background:#8cbf84;padding:22px 28px;color:#ffffff;">
   <table width="100%"><tr>
    <td style="font-size:22px;font-weight:bold;">tuterapia</td>
    <td align="right" style="font-size:12px;letter-spacing:1px;">EQUIPO DE TALENT</td>
   </tr></table>
  </div>
  ${stepperHtml(1)}
  <div style="padding:28px;">
   <p style="font-size:16px;margin:0 0 16px;">${hola}</p>
   <div style="background:#f3f8f0;border-radius:10px;padding:14px 18px;font-size:15px;line-height:1.6;margin:0 0 20px;">&#10003; <b>Recibimos el comprobante de tu unipersonal.</b> ¡Gracias!</div>
   <p style="font-size:15px;line-height:1.6;margin:0 0 22px;">Ya podés agendar tu entrevista con nosotras. Elegí el día y horario que mejor te quede:</p>
   <div style="text-align:center;margin:0 0 24px;">
    <a href="${linkAgenda}" style="display:inline-block;background:#86be7a;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:14px 30px;border-radius:8px;">Agendar entrevista</a>
   </div>
   <p style="font-size:15px;line-height:1.6;margin:0 0 18px;">Si por algún motivo necesitás reprogramarla, te pedimos que la canceles desde el calendario y nos escribas para contarnos el motivo, con un mínimo de 24 horas de anticipación.</p>
   <p style="font-size:15px;line-height:1.6;margin:0 0 24px;">En la confirmación de la reserva hay información importante para que leas antes de la entrevista.</p>
   <p style="font-size:15px;margin:0 0 2px;">Saludos,</p>
   <p style="font-size:15px;margin:0;"><b style="color:#2e5d45;">Equipo de Talent</b><br><span style="color:#8a9a8f;">Tu Terapia</span></p>
  </div>
  <div style="background:#223a30;color:#cdd8cf;text-align:center;font-size:12px;padding:14px;">Este mail es parte del proceso de selección de Tu Terapia</div>
 </div>
</div>`;
}
