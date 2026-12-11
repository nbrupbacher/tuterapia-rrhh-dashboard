-- APLICADA el 2026-12-11 en Supabase (migración reclu_citas), con OK de Caro, tras ensayo con rollback.
--
-- Citas de entrevista desde las agendas de Orne y Belu
-- (docs/reclutamiento-tablero.md, "Agenda").
--
-- Un Apps Script en la cuenta de cada agenda (talent@tuterapia.com.ar para
-- Orne, people@tuterapia.com.uy para Belu) avisa cada 5 minutos qué citas se
-- reservaron, cambiaron de hora o se cancelaron. El servidor las cruza con la
-- persona por mail (o por nombre si el mail no coincide) y:
--   - reserva nueva: pasa a Entrevista con la fecha (antes era el clic "Agendó")
--   - cambio de hora o reserva nueva tras cancelar: cuenta una reprogramación
--     (la tarjeta muestra ↻ N; no hay aviso, algunos reprograman 5 veces)
--   - cancelación: aviso "Canceló la entrevista" hasta Visto o nueva reserva
--
-- Se guarda solo lo de la cita (cuándo, estado, horas anteriores), no el mail
-- ni el nombre con que reservó.

create table public.reclu_citas (
  id            uuid primary key default gen_random_uuid(),
  proceso_id    uuid not null references public.reclu_procesos(id) on delete cascade,
  cuenta        text not null,               -- la cuenta de la agenda
  recruiter     text not null,
  event_id      text not null,               -- evento del calendario
  inicio        timestamptz not null,
  estado        text not null default 'reservada' check (estado in ('reservada', 'cancelada')),
  -- Horas anteriores de esta misma cita, si la movieron: [{"inicio", "cambio_at"}].
  historial     jsonb not null default '[]'::jsonb,
  cancelada_at  timestamptz,
  vista_at      timestamptz,                 -- solo para el aviso de cancelación
  vista_por     text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (cuenta, event_id)
);

create index reclu_citas_proceso on public.reclu_citas (proceso_id, created_at);

-- El equipo logueado ve y marca Visto. Anotar citas lo hace solo el servidor,
-- cuando el script avisa (clave de servicio, saltea RLS).
alter table public.reclu_citas enable row level security;
create policy "auth lee reclu_citas"   on public.reclu_citas for select to authenticated using (true);
create policy "auth marca reclu_citas" on public.reclu_citas for update to authenticated using (true) with check (true);
