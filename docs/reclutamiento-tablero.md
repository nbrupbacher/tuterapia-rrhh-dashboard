# Solapa Reclutamiento: tablero por etapas

Las reglas de la solapa nueva. Se construye contra este documento, no de
memoria: si una regla cambia, se cambia acá primero.

- Diseño: maqueta v16, https://claude.ai/artifact/Eo8mp8NiRgpeX23pJnjYFv
- Qué dispara cada botón: doc de Talent "Reclu mails automatizados"
  (1lQnPUEvH7bF1XiyXYWr4Vqev6RdsaAjKsonJIeseRAM).
- Textos y código de los mails: doc de Talent
  "Traspaso_Automatizaciones_Reclutamiento_TuTerapia.md"
  (1a36Qrpj_2m02UcgHeG5oCgoj0j_pympW6A5maUpPzMo), más la propuesta de Uruguay
  que sale hoy desde talent@tuterapia.com.uy.
- Tablas: `supabase/aplicadas/2026-12-09_reclutamiento_tablero.sql`
  (`reclu_procesos`, `reclu_movimientos`, `reclu_entrevistas`).

Reemplaza entera a la solapa vieja (lista con filtros). De la vieja se
conservan los datos y la lógica: `postulaciones`, el cruce con quienes ya
estuvieron (`bajas_historicas`, `perfiles_plataforma`) y los mínimos
(`lib/reclutamiento.ts`).

## Tres vistas

1. **Para revisar.** Las postulaciones del form de Requisitos que todavía no
   se decidieron. La Matrix propone avanzar o no según los mínimos y el
   historial. Entre los mínimos está el CUIT (AR) / RUT (UY): es la pregunta
   del monotributo / la unipersonal (antes se preguntaba "¿tenés?" y decían
   que sí sin tenerlo). Un número del largo justo (11 / 12 dígitos) es Sí; si
   escribió otra cosa, se muestra en rojo lo que puso y no cumple.
   Botones: **Orne**, **Belu** (avanza y queda como su recruiter)
   o **No avanza** con motivo de la lista y comentario opcional. Atajos
   O / B / N, J / K para moverse.
   **Ya resueltas** (cuarta tarjeta): las que no tienen decisión en la Matrix
   pero ya tienen resultado, y por eso no cuentan para revisar. Entró a la
   plataforma después de esa postulación (atiende o ya se fue), o, si es de
   antes del tablero (11/12/2026), ya pasó por la planilla Proceso y
   Contratos. Solo con coincidencia por mail. Quien vuelve a postularse
   después de haber entrado sigue en Para revisar.
   **Consultas** (tarjeta ámbar): cuando un perfil les da duda, "Que la mire
   Belu / Orne" lo saca de Para revisar y lo deja acá con "⚑ Para Belu" y el
   comentario como nota (`reclu_consultas`, una por postulación). Se pasan
   perfiles de los dos países. La otra decide como siempre y la consulta deja
   de contar sola; "Sacar de Consultas" la devuelve a Para revisar. No tiene
   filtro de período: una consulta vieja no se pierde.
2. **Proceso por etapas.** El tablero. Filtro por recruiter (Todas / Orne /
   Belu) y por país.
3. **Métricas.** Volumen, qué pasó con cada propuesta mes a mes, tiempos,
   por recruiter y motivos de No avanza.
   Arranca en octubre 2026. Octubre y noviembre salen de la planilla Proceso
   y Contratos (quienes entraron al proceso, por recruiter y resultado) y de
   las postulaciones del form; desde diciembre, del tablero. Tiempos y
   motivos solo existen desde el tablero.

Al lado del buscador, en Para revisar y el tablero: **modalidad** (Ambas /
Online / Presencial) y **ubicación** (texto libre sobre "¿Dónde atiendes
presencial?"). Filtran las dos vistas, no Métricas. Con filtro, los
importados de la planilla (sin postulación) no aparecen.

Arriba de todo, en cualquier vista: **buscador** por nombre, mail o
teléfono, sin tildes ni mayúsculas. Busca en la bandeja, el tablero y lo
archivado, y abre la ficha.

## Etapas

| Etapa | Clave | Plazo | Botón para avanzar | Mail al avanzar |
|---|---|---|---|---|
| Propuesta enviada | `propuesta` | 7 días | (pasa sola al agendar; UY: "Llegó el comprobante") | UY: "Agendá tu meet" |
| Link de agenda (solo UY) | `agenda` | 7 días | (pasa sola al agendar) | — |
| Entrevista | `entrevista` | — | Pasó → situacional | Próximo paso (situacional) |
| Situacional | `situacional` | próximo día hábil | Avanza | Últimos pasos (2 forms) |
| Últimos pasos | `ultimos` | 24 h | Enviar T&C (con los 2 forms) | T&C + sobre de DocuSign |
| Términos y condiciones | `tyc` | 48 h | Activar perfil | — |
| Activar perfil | `activar` | — | Perfil activado | Comienza la experiencia |
| Comenzó | `comenzo` | — | — | — |
| No avanza | `no_avanza` | — | — | Según el motivo (ver abajo) |

- Se avanza de a una etapa. Para atrás se puede arrastrar a cualquier etapa
  anterior (también desde Comenzó), con confirmación y sin mail, para corregir
  errores; si vuelve antes de Comenzó se destilda Perfil activado. "Cambiar
  etapa (sin mail)" en la ficha permite cualquier etapa (excepciones, por
  ejemplo una UY sin comprobante). Si se elige No avanza, pide el motivo y deja
  marcado "No mandar mail" (caso típico: la devolución ya se mandó aparte).
- **No avanza** desde cualquier etapa, siempre con motivo. Motivos: No
  contesta, Fuera de plazo, Propuesta económica, Presencia, No se presentó,
  No cumple requisitos, No pasó la entrevista, Muy junior, Desistió, Otro.
- Cada cambio de etapa escribe una línea en `reclu_movimientos` (de dónde, a
  dónde, quién, cuándo). Nunca se borra: de ahí salen los tiempos.
- **T&C**: el mail de la Matrix solo avisa que llega el contrato. El sobre de
  DocuSign lo manda Talent (Belu) a mano y lo tilda como **Contrato enviado**
  (`contrato_enviado_at`), así se sabe a quién ya se le mandó. Después,
  **Firmó · datos OK** (`tyc_firmado_at`): un solo tilde para la firma y el
  control de datos contra Info plataforma, a propósito, para que no se
  saltee el control.
  La Matrix ayuda con la firma: el script de talent@ de cada país toma el
  "Completado" de DocuSign (talent@ va con copia, en el orden 2 de la
  plantilla) y le manda la constancia a `/api/talent/reclu-firmas`. Ahí se lee
  por posición (`lib/constancia.ts`: DocuSign dibuja los datos en una capa
  aparte, y el texto plano sale desordenado), se busca el proceso por mail,
  nombre del asunto o CUIT/RUT, y se compara nombre, mail, CUIT/RUT y (AR) el
  DNI dentro del CUIT. Se guarda solo cuándo firmó y qué coincide
  (`tyc_firma_detectada_at`, `tyc_control`), nunca los datos. La tarjeta
  muestra "✓ Firmó en DocuSign … · coinciden …" o "⚠ no coincide: …".
  Matrícula, domicilio y teléfono no tienen con qué compararse: los mira Talent.
  Si cambia la plantilla de la constancia, hay que volver a medir las filas.
- **Perfil activado** manda "Comienza la experiencia" (lleva los links de los
  grupos) y pasa sola a Comenzó. Los WhatsApp de Caro y Orne se tildan a mano
  después, en la ficha: la tarjeta de Activar perfil solo tiene el botón.
- Entrevista: disponibilidad y modalidad se confirman contra lo que puso en el
  form (Confirma / Cambió + nota). No cuentan para la decisión sugerida.
- Entrevista: evaluación con 3 requisitos, 10 preguntas (Bien / A revisar /
  Mal, ★ las que pesan) y decisión final Avanza / En duda / No avanza. Se
  guarda sola. Sugerida: requisito sin cumplir → revisar; Mal en una ★ o 2
  Mal → No avanza; 1 Mal o 3 A revisar → En duda; si no, Avanza. En duda no
  manda nada y queda en Entrevista marcada.
- Uruguay: la propuesta pide el comprobante DGI de la unipersonal y **no**
  trae el link de agenda. "Llegó el comprobante" manda "Agendá tu meet" en el
  mismo hilo y pasa a Link de agenda.

## Colores

- **Rojo:** solo No avanza.
- **Ámbar con reloj ⏰:** se pasó del plazo. Un solo nivel; el texto dice
  cuántos días van. El plazo corre solo mientras esperamos a la persona: si
  ya respondió, no se marca.
- Ámbar también para "En duda" y "Para mirar" en la bandeja.
- Verde: hecho.
- A la persona nunca le llega un recordatorio: el vencido es una alerta solo
  para nosotras.

## Comenzó y No avanza: 30 días

En el tablero se ven solo los últimos 30 días. Arriba de la columna:
"últimos 30 días · N en total". Excepción: en Comenzó, si falta un WhatsApp,
sigue visible (y en ámbar con ⏰ pasados los 30 días) hasta que se agende. Lo
anterior queda guardado, cuenta en Métricas y aparece en el buscador.

## Mails

- Salen desde talent@ del país de la persona, **en el mismo hilo**. Las
  excepciones son el sobre de DocuSign y la confirmación de Calendar.
- Los manda un Apps Script en cada casilla (talent@tuterapia.com.ar y
  talent@tuterapia.com.uy), adaptado del código de Talent con sus mismos
  textos y diseño. El encabezado de pasos (Aplicación → Propuesta →
  Evaluación → Ingreso → Onboarding) no cambia: los dos mails de Uruguay del
  comprobante van en "Propuesta".
- **Cola:** la Matrix no manda el mail directo. Anota el mail pendiente y el
  script de la casilla lo pasa a buscar cada minuto, lo manda y avisa que
  salió (con el hilo). Si el script se cae, los mails esperan y no se
  pierden; la ficha muestra cada mail con su estado.
- **Modo prueba:** mientras esté prendido, todo mail sale a la dirección de
  prueba y nunca a la persona, aunque se apriete un botón con alguien real.
  Se apaga solo cuando Caro lo dice.
- La autenticación de los scripts (`lib/google-script-auth.ts`) acepta
  @tuterapia.com.uy y @tuterapia.com.ar, y cada casilla solo ve los mails de
  su país. El script de cada casilla igual tiene que estar habilitado en
  `cx_planilla_clientes` (se hace el día que se conecta).
- Fuera de la Matrix sigue la automatización #0 de Talent (mail de
  Requisitos a quien se registra en la web).
- Los Team Leaders ya no aparecen (dejan de existir en enero de 2027): las
  consultas van a Orne o Caro. En la propuesta de Argentina se suma el
  beneficio de descuentos en consultorios (sin nombrar zonas). Honorarios y
  tablas de "primeros tres meses" actualizados al 1/1/2027: Tranquilo usa el
  valor online; Estándar y Activo, el promedio entre online y presencial.
- Textos: "equipo", nunca "staff"; "Términos & Condiciones", nunca
  "contrato"; "nuestro asistente". El círculo de Evaluación e Ingreso queda a
  la mitad cuando la persona ya hizo la primera de sus dos partes.

## Respuestas

Si la persona contesta un mail ("no puedo en ningún horario", manda el
comprobante, pregunta algo), la respuesta llega a talent@ como siempre y
**además** la tarjeta y la ficha muestran "✉️ Respondió" (o "📎 Respondió con
adjunto", o "⚠️ El mail no se pudo entregar" si rebotó), con un link al hilo
en Gmail.

- Lo detecta el mismo script de la cola, cada 5 minutos, mirando los hilos
  de quienes siguen en proceso (y 14 días más después de Comenzó o No
  avanza). Cuenta todo mensaje del hilo que no salió de la casilla.
- El aviso queda hasta que alguien aprieta **Visto** o mueve a la persona de
  etapa. Una respuesta nueva lo vuelve a prender.
- No se guarda el texto ni el remitente: solo que respondió, cuándo, si traía
  adjunto y el hilo. Se lee y se contesta en Gmail, en el mismo hilo.
- No avanza nada solo: un comprobante adjunto igual lo revisa Talent y
  aprieta "Llegó el comprobante".

## Agenda

Las entrevistas se reservan en la agenda de citas de Orne (cuenta
talent@tuterapia.com.ar) o de Belu (cuenta people@tuterapia.com.uy). Un Apps
Script en cada una de esas cuentas (`apps-script/agenda-reclutamiento`) le
avisa a la Matrix cada 5 minutos:

- **Reserva:** la persona pasa sola a Entrevista con la fecha y la hora. Se
  la encuentra por el mail con que reservó; si reservó con otro, por el
  nombre completo, y solo si hay una sola persona con ese nombre. Si no se la
  encuentra, no se mueve a nadie: queda el botón "Agendó →" a mano.
- **Reprogramación** (cambia la hora, o cancela y vuelve a reservar): no hay
  aviso. La tarjeta muestra **↻ N** al lado de la fecha, en ámbar desde la
  tercera vez. La ficha muestra cada fecha que tuvo.
- **Cancelación:** aviso "❌ Canceló la entrevista" en la tarjeta hasta que
  alguien aprieta Visto o la persona vuelve a reservar. No se la mueve de
  etapa: Talent decide.
- **Quién cambió o canceló:** Calendar no lo dice. Si fue la recruiter, lo
  marca con **"Fue la reclu"** (en el aviso de cancelación y en el historial
  de la ficha) y ese cambio no suma al ↻ del postulante
  (`reclu_citas.cancelada_por`, y `por` en cada cambio del historial).
- **Si una recruiter invita a la otra** a su entrevista, el evento aparece en
  las dos agendas con el mismo id. Cuenta una sola vez para el ↻ (antes sumaba
  uno falso, pasó el 16/12). La cita de la segunda agenda se anota solo para
  el aviso de abajo; no mueve ni cambia el proceso.

## Pasar el proceso

Cuando una tiene la agenda llena se pasan entrevistas. En la ficha, al lado
de la recruiter, **"Pasar a Belu / Orne"** (con un por qué opcional). Cambia
la recruiter del proceso (y con ella los mails que salen después) y queda en
el historial: "Pasó de Orne a Belu · quién". No es un cambio de etapa: no
cuenta en Métricas.

Si la otra quedó invitada a la entrevista, la tarjeta muestra **"👥 Belu
también está en la entrevista"** con "Pasar a Belu" o "Sigue con Orne" (solo
acompaña; apaga el aviso). Nunca se pasa solo. "Hecha con" en la evaluación
dice quién tenía el proceso cuando se completó.
- Solo cuentan los eventos con "Entrevista" en el título. No se guarda el
  mail ni el nombre con que reservó, solo la cita.
- El mail de confirmación lo manda Google desde la cuenta de la agenda (para
  Orne, talent@tuterapia.com.ar aunque la persona sea de Uruguay). Si
  responde ese mail, la respuesta va a esa cuenta y no aparece en
  "Respondió".

## Lo automático

Se conecta de a una pieza. Mientras una no esté conectada, se marca con un
click desde el mismo lugar donde después aparecerá sola, así la pantalla no
cambia.

| Qué | Cómo se detecta |
|---|---|
| Agendó (Propuesta / Link de agenda → Entrevista) | La reserva en la agenda de Orne o Belu (ver "Agenda") |
| Grabación de la entrevista | Adjunto del evento de la agenda (Meet la adjunta al terminar de guardarla); si no, se pega a mano |
| Respondió el situacional | El formulario (de talent@tuterapia.com.ar, recopila el mail). Lo avisa el script de agenda de esa cuenta; cruza por mail y, si no, por nombre único. Si responde estando en Entrevista, la tarjeta lo muestra. Guarda el link a su fila en la planilla de respuestas (`situacional_url`; la fila sale del orden de las respuestas, no ordenar la planilla): "Ver situacional ↗" en la tarjeta y la ficha |
| Info plataforma y Especializaciones | Los formularios (Info Plataforma UY y AR, Especializaciones). Los lee el script de mails de talent@tuterapia.com.uy cada 5 minutos y manda solo mail, nombre y hora; cruza por mail (o nombre único). Tilda, no mueve de etapa. Guarda el link a la fila de la respuesta (`info_plataforma_url`, `especializaciones_url`; en Info Plataforma la fila se busca por la hora en la planilla vinculada al formulario): "Ver … ↗" en la ficha, al lado de "Ver situacional" (en la tarjeta solo los tildes). No ordenar esas planillas |
| Firmó T&C | Aviso de sobre completado de DocuSign a talent@ (va con copia) |

## Prueba

Lunes 14/12, en vivo con Caro, Orne y Belu: Caro se postula por el form real
(una de Argentina y otra de Uruguay, con su mail +prueba) y se sigue de
punta a punta con el modo prueba prendido. La postulación de prueba se
borra al final, con OK.

## Mail de No avanza según el motivo

Antes salía siempre la devolución ("avanzamos con otros perfiles"), también a
quien no se presentó o no contestó. Ahora depende del motivo
(`mailNoAvanza` en `components/reclutamiento/datos.ts`):

| Motivo | Mail | Desde |
|---|---|---|
| No pasó la entrevista · No cumple requisitos · Presencia | Devolución del Proceso Tu Terapia | Solo Entrevista y Situacional |
| Muy junior (buen perfil, falta recorrido) | Devolución con texto propio, deja la puerta abierta | Solo Entrevista y Situacional |
| No se presentó | Cierre del Proceso (no pudimos concretar la entrevista) | Cualquier etapa |
| No contesta · Fuera de plazo | Cierre del Proceso (no recibimos respuesta) | Cualquier etapa |
| Propuesta económica · Desistió | Cierre del Proceso (gracias por avisar) | Cualquier etapa |
| Otro | Ninguno | — |

La ficha muestra qué mail va a salir antes de confirmar, con "No mandar mail"
para la excepción (queda en el historial como "motivo · sin mail"). Los cierres
no invitan a volver a postularse: pedido de Talent.

La **devolución** (también la de Muy junior) no sale enseguida: sale 3 horas después (`horaDevolucion`),
para que no parezca decidida en la misma llamada. Si cae después de las 20 h
o antes de las 9 h (hora de AR y UY), sale a las 9. Mientras espera, la ficha
muestra "sale 17/12 19:30" y un **No mandar** que la frena. Los cierres y el
situacional salen en el momento. La espera la hace la Matrix (la cola no le
pasa el mail al script antes de `salir_desde`): el script no cambia.

## Grabación de la entrevista

Cuando Meet termina de guardar la grabación, la adjunta al evento del
calendario. Para el script de agenda eso es un cambio más del evento: manda el
link (`grabacion`) y la Matrix lo guarda en `grabacion_url` si estaba vacío
(si la recruiter pegó otro a mano, ese manda). Vale en cualquier etapa.

Si no aparece: la entrevista no se grabó, o la grabó alguien que no es dueña
del evento. Se pega a mano en la ficha.

Para las entrevistas anteriores a la actualización del script: correr una vez
`empezarDeNuevo()` en cada casilla; la próxima vuelta vuelve a mirar los
últimos 14 días y completa las grabaciones que ya estaban adjuntas.

