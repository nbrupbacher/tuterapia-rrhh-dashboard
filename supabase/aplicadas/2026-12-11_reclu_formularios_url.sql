-- Link a la fila de la respuesta en la planilla de cada formulario de Últimos
-- pasos ("Ver respuesta ↗" en la ficha). Lo completa el script de mails de
-- talent@tuterapia.com.uy vía /api/talent/reclu-formularios. Solo el link: los
-- datos del formulario (Info Plataforma tiene datos bancarios) no se guardan.
-- Aplicada el 11/12/2026 con OK de Caro.
alter table public.reclu_procesos add column if not exists info_plataforma_url text;
alter table public.reclu_procesos add column if not exists especializaciones_url text;
comment on column public.reclu_procesos.info_plataforma_url is 'Link a la fila de la respuesta en la planilla de Info Plataforma (UY o AR). Lo pone el script.';
comment on column public.reclu_procesos.especializaciones_url is 'Link a la fila de la respuesta en la planilla de Especializaciones. Lo pone el script.';
