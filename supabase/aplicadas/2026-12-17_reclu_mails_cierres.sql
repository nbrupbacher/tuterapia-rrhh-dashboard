-- Mails de cierre de No avanza según el motivo (no se presentó, sin respuesta,
-- desistió). Solo amplía la lista de tipos permitidos: no toca filas.
-- Aplicada el 17/12/2026 con OK de Caro, antes de mergear el código.
alter table public.reclu_mails drop constraint reclu_mails_tipo_check;
alter table public.reclu_mails add constraint reclu_mails_tipo_check check (tipo = any (array[
  'propuesta', 'agenda_uy', 'proximo', 'ultimos', 'tyc', 'comienza', 'devolucion',
  'cierre_ausente', 'cierre_sin_respuesta', 'cierre_desiste'
]));
