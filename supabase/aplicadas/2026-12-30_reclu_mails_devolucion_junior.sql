-- Devolución para perfiles "muy junior". Solo amplía la lista de tipos
-- permitidos: no toca filas.
-- Aplicada el 30/12/2026 con OK de Caro, antes de mergear el código.
alter table public.reclu_mails drop constraint reclu_mails_tipo_check;
alter table public.reclu_mails add constraint reclu_mails_tipo_check check (tipo in (
  'propuesta', 'agenda_uy', 'proximo', 'ultimos', 'tyc', 'comienza', 'devolucion',
  'cierre_ausente', 'cierre_sin_respuesta', 'cierre_desiste', 'devolucion_junior'
));
