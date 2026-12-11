-- Link a la respuesta del formulario situacional de cada persona (la vista
-- "Individual" de Google Forms). Lo completa el script de agenda de
-- talent@tuterapia.com.ar al avisar la respuesta; la Matrix muestra
-- "Ver situacional ↗". Aplicada el 11/12/2026 con OK de Caro.
alter table public.reclu_procesos add column if not exists situacional_url text;
