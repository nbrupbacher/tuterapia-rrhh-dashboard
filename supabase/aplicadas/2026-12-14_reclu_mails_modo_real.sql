-- Fin de la prueba: los mails nuevos de la cola salen reales.
-- Antes se borraron los dos procesos de prueba (CARO PRUEBA UY y Orne TEST).
-- Para volver a modo prueba: set default true (y MODO_PRUEBA = true en los scripts).
-- Aplicada el 14/12/2026 con OK de Caro.
alter table public.reclu_mails alter column modo_prueba set default false;
