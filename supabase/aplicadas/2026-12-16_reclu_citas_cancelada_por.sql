-- Aplicada el 16/12/2026 con OK de Caro.
-- Quién canceló la entrevista: la recruiter o el postulante
-- (docs/reclutamiento-tablero.md, "Agenda"). Calendar no lo dice; la
-- recruiter lo marca con "Fue la reclu". Null = el postulante (como hasta
-- ahora). Los cambios de hora se marcan en `historial` (campo `por`), sin
-- columna nueva.
alter table public.reclu_citas add column if not exists cancelada_por text;
comment on column public.reclu_citas.cancelada_por is 'Recruiter que canceló (marcado a mano con "Fue la reclu"); null = el postulante.';
