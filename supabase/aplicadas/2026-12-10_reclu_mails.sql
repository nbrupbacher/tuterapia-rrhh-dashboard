-- APLICADA el 2026-12-10 en Supabase (migración reclu_mails), con OK de Caro, tras ensayo con rollback.
--
-- Cola de mails de Reclutamiento (docs/reclutamiento-tablero.md, "Mails").
--
-- La Matrix no manda mails directo: cada botón que dispara un mail agrega una
-- fila acá. El Apps Script de cada casilla (talent@ AR y talent@ UY) pasa
-- cada minuto, toma las pendientes de su país, manda el mail en el mismo hilo
-- y marca la fila como enviada con el hilo de Gmail. Si el script se cae, los
-- mails esperan y no se pierden. La ficha de cada persona muestra sus mails
-- con el estado.
--
-- modo_prueba se fija al crear la fila: con modo prueba el script manda a la
-- dirección de prueba y nunca a `para`, aunque después se apague el modo.

create table public.reclu_mails (
  id            uuid primary key default gen_random_uuid(),
  proceso_id    uuid references public.reclu_procesos(id) on delete cascade,
  pais          text not null check (pais in ('AR', 'UY')),
  tipo          text not null check (tipo in
                  ('propuesta', 'agenda_uy', 'proximo', 'ultimos', 'tyc',
                   'comienza', 'devolucion')),
  para          text not null,               -- mail de la persona
  nombre        text,                        -- para el saludo
  recruiter     text,                        -- de quién es el link de agenda
  estado        text not null default 'pendiente' check (estado in
                  ('pendiente', 'enviado', 'error', 'cancelado')),
  modo_prueba   boolean not null default true,
  thread_id     text,                        -- hilo de Gmail, para el mismo hilo
  error         text,
  intentos      int not null default 0,
  pedido_por    text not null,               -- quién apretó el botón
  created_at    timestamptz not null default now(),
  enviado_at    timestamptz
);

-- Lo que lee el script cada minuto.
create index reclu_mails_pendientes on public.reclu_mails (pais, created_at)
  where estado = 'pendiente';
create index reclu_mails_proceso on public.reclu_mails (proceso_id, created_at);

-- El equipo logueado ve y agrega (los botones). Marcar como enviado lo hace
-- solo el servidor, cuando el script avisa (clave de servicio, saltea RLS).
alter table public.reclu_mails enable row level security;
create policy "auth lee reclu_mails"    on public.reclu_mails for select to authenticated using (true);
create policy "auth agrega reclu_mails" on public.reclu_mails for insert to authenticated with check (true);
