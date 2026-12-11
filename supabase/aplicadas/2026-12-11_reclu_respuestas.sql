-- APLICADA el 2026-12-11 en Supabase (migración reclu_respuestas), con OK de Caro, tras ensayo con rollback.
--
-- Respuestas de los postulantes a los mails de Reclutamiento
-- (docs/reclutamiento-tablero.md, "Respuestas").
--
-- Si alguien contesta un mail de la cola ("no puedo en ningún horario", manda
-- el comprobante), la respuesta cae en la casilla talent@ y antes la Matrix
-- no se enteraba: la persona quedaba esperando hasta la alerta de los 7 días.
-- Ahora el Apps Script de cada casilla revisa los hilos que mandó y anota acá
-- cada mensaje que no salió de la casilla. La tarjeta muestra "Respondió"
-- hasta que alguien lo marca como visto o mueve a la persona de etapa.
--
-- No se guarda el texto ni el remitente: solo que respondió, cuándo y el hilo
-- para abrirlo en Gmail. El contenido se lee y se contesta en Gmail.

create table public.reclu_respuestas (
  id           uuid primary key default gen_random_uuid(),
  proceso_id   uuid not null references public.reclu_procesos(id) on delete cascade,
  pais         text not null check (pais in ('AR', 'UY')),
  thread_id    text not null,               -- hilo de Gmail, para el link
  message_id   text not null unique,        -- el script reporta cada vuelta: sin duplicados
  recibida_at  timestamptz not null,
  con_adjunto  boolean not null default false,
  rebote       boolean not null default false, -- aviso de "no se pudo entregar", no una respuesta
  vista_at     timestamptz,
  vista_por    text,
  created_at   timestamptz not null default now()
);

-- Lo que lee la Matrix: las que nadie vio todavía.
create index reclu_respuestas_sin_ver on public.reclu_respuestas (proceso_id)
  where vista_at is null;

-- El equipo logueado ve y marca como vista. Anotar respuestas lo hace solo el
-- servidor, cuando el script avisa (clave de servicio, saltea RLS).
alter table public.reclu_respuestas enable row level security;
create policy "auth lee reclu_respuestas"   on public.reclu_respuestas for select to authenticated using (true);
create policy "auth marca reclu_respuestas" on public.reclu_respuestas for update to authenticated using (true) with check (true);
