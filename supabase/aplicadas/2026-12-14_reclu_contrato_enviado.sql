-- Tilde "Contrato enviado" en la etapa T&C: el sobre de DocuSign lo manda
-- Talent a mano (Belu), y sin esto no se sabe a quién ya se le mandó.
-- tyc_enviado_at es otra cosa: el mail de la Matrix que avisa que llega.
-- Aplicada el 14/12/2026 con OK de Caro.
alter table public.reclu_procesos add column if not exists contrato_enviado_at timestamptz;
comment on column public.reclu_procesos.contrato_enviado_at is 'Cuándo Talent mandó el sobre de DocuSign (tilde a mano en T&C).';
