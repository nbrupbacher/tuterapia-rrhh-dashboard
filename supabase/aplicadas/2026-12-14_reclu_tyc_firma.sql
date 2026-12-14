-- Firma de T&C detectada: el script de talent@ manda a la Matrix cada
-- "Completado" de DocuSign con la constancia; la Matrix la lee y compara con
-- el form (nombre, mail, CUIT/RUT y, en AR, DNI dentro del CUIT).
-- Se guarda solo cuándo firmó y si cada dato coincide: los datos de la
-- constancia no se guardan. "Firmó · datos OK" (tyc_firmado_at) lo sigue
-- tildando Talent.
-- Aplicada el 14/12/2026 con OK de Caro.
alter table public.reclu_procesos add column if not exists tyc_firma_detectada_at timestamptz;
alter table public.reclu_procesos add column if not exists tyc_control jsonb;
comment on column public.reclu_procesos.tyc_firma_detectada_at is 'Cuándo llegó el Completado de DocuSign (lo pone el script de talent@).';
comment on column public.reclu_procesos.tyc_control is '{msg, leida, error, items:[{campo, estado: ok|distinto|vacio|sin_dato}]}: resultado de comparar la constancia, sin los datos.';
