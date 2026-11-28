-- ============================================================
-- APLICADA el 2026-11-28 (migración "perfiles_plataforma"), con OK de Talent.
-- Solo crea una tabla nueva, no toca ninguna existente ni sus datos (acuerdo
-- del 2026-11-05).
--
-- Reclutamiento: todos los perfiles que hubo en la plataforma (activos e
-- inactivos), del export "terapeutas" de la plataforma (uno por país). Sirve
-- para reconocer a quien estuvo y se fue ANTES de abril 2026 (`therapists`
-- arranca con los CSV mensuales) y se vuelve a postular.
--
-- El export no dice si el perfil está activo: un perfil que no está en
-- `therapists` y cuyo número es menor que el último que conoce la Matrix es
-- un inactivo. Uno con número mayor es un alta posterior al último CSV.
--
-- Solo se guarda número de perfil, país, nombre y mail. El export trae
-- también teléfono, fecha de nacimiento, edad y género: eso NO se guarda.
--
-- La carga es por app/api/talent/perfiles-plataforma (usuario logueado).
-- ============================================================

create table public.perfiles_plataforma (
  -- Número de perfil en la plataforma (el mismo `id` de `therapists`).
  id          text primary key,
  pais        text not null check (pais in ('AR', 'UY')),
  nombre      text not null,
  email       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index perfiles_plataforma_email on public.perfiles_plataforma (lower(email)) where email is not null;

create trigger perfiles_plataforma_updated_at before update on public.perfiles_plataforma
  for each row execute function public.set_updated_at();

alter table public.perfiles_plataforma enable row level security;
create policy "Authenticated users can read perfiles_plataforma"
  on public.perfiles_plataforma for select to authenticated using (true);
