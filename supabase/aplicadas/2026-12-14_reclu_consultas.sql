-- "Que la mire Belu / Orne" en Postulaciones (docs/reclutamiento-tablero.md,
-- "Consultas"). Pedido de Orne: a veces un perfil les da duda y quieren que
-- lo mire la otra antes de decidir. Se pasan perfiles de los dos países.
--
-- Una fila por postulación: si se la vuelven a pasar, se pisa. Mientras la
-- postulación no tenga decisión, sale de "Para revisar" y aparece en
-- "Consultas" con "⚑ Para Belu". Al decidir (avanza o no) deja de importar
-- sola: no hace falta borrarla.

create table public.reclu_consultas (
  postulacion_id uuid primary key references public.postulaciones(id) on delete cascade,
  para           text not null check (para in ('Orne', 'Belu')),
  nota           text,
  pedido_por     text not null,
  created_at     timestamptz not null default now()
);

alter table public.reclu_consultas enable row level security;
create policy "auth lee reclu_consultas"    on public.reclu_consultas for select to authenticated using (true);
create policy "auth crea reclu_consultas"   on public.reclu_consultas for insert to authenticated with check (true);
create policy "auth cambia reclu_consultas" on public.reclu_consultas for update to authenticated using (true) with check (true);
create policy "auth borra reclu_consultas"  on public.reclu_consultas for delete to authenticated using (true);
