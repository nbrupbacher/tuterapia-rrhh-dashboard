-- APLICADA el 2026-12-09 en Supabase (migración reclutamiento_tablero), con OK de Caro, tras ensayo con rollback.
-- ============================================================
--
-- Revisada el 2026-12-09 con todo lo definido hasta la maqueta v14 y el doc
-- de Talent "Reclu mails automatizados".
--
-- Fase 1 del tablero de Reclutamiento en la Matrix (maqueta:
-- https://claude.ai/artifact/Eo8mp8NiRgpeX23pJnjYFv). Todo el proceso de cada
-- persona, de la propuesta a "Comenzó", se lleva desde la solapa Reclutamiento
-- en vez de la planilla "Proceso y Contratos".
--
-- Qué hace:
--   1. Crea 3 tablas nuevas (vacías): reclu_procesos, reclu_movimientos,
--      reclu_entrevistas.
--   2. Cambia una regla de postulacion_decisiones (hoy con 0 filas): el motivo
--      pasa a ser de una lista corta ("Presencia" tiene 9 letras y hoy exige
--      10) y se agrega un comentario opcional aparte.
-- No borra ni modifica ningún dato existente. La carga inicial desde la
-- planilla es un paso aparte, con su propio OK.
-- ============================================================

-- 1. Una fila por persona en proceso ----------------------------------------
create table public.reclu_procesos (
  id                  uuid primary key default gen_random_uuid(),
  -- De qué postulación viene. Vacío en los que se cargan desde la planilla
  -- vieja y no se pueden unir con el form.
  postulacion_id      uuid references public.postulaciones(id) on delete set null,
  -- Clave de la fila de la planilla (tabla procesos) para los importados.
  planilla_clave      text unique,
  pais                text not null check (pais in ('AR', 'UY')),
  nombre              text not null,
  email               text,
  telefono            text,
  recruiter           text not null,          -- 'Orne' / 'Belu' (lista en el código)
  etapa               text not null check (etapa in
                        ('propuesta', 'agenda', 'entrevista', 'situacional',
                         'ultimos', 'tyc', 'activar', 'comenzo', 'no_avanza')),
  -- 'agenda' = "Link de agenda", solo Uruguay: ya mandó el comprobante DGI y
  -- le salió el link para agendar. En Argentina se pasa de propuesta a
  -- entrevista directo.
  -- Desde cuándo está en esta etapa: de acá salen los días, los colores y la
  -- alerta interna de 7 días sin agendar (a la persona no le llega nada).
  -- Vacío en los importados (la planilla no guarda fechas por paso).
  etapa_desde         timestamptz,
  destacado           boolean not null default false,
  -- No avanza
  motivo_no_avanza    text,                   -- de la lista (código)
  salio_en            text,                   -- etapa en la que salió
  -- Lo que se va completando en cada etapa (fecha = hecho)
  entrevista_at       timestamptz,            -- cuándo es la entrevista
  grabacion_url       text,
  situacional_at      timestamptz,            -- respondió el situacional
  info_plataforma_at  timestamptz,
  especializaciones_at timestamptz,
  -- T&C por DocuSign: talent@ del país va "con copia" en las plantillas, así
  -- que el envío y el "completado" se detectan por esos avisos (plan
  -- Standard, sin API).
  tyc_enviado_at      timestamptz,
  tyc_firmado_at      timestamptz,
  -- Solo UY: la propuesta pide el comprobante de la unipersonal y sin él no
  -- recibe el link de agenda. dgi_excepcion = se la dejó agendar sin
  -- comprobante (lo decide Talent, a mano).
  dgi_recibido_at     timestamptz,
  dgi_link            text,
  dgi_excepcion       boolean not null default false,
  -- Tildar "Perfil activado" manda "Comienza la experiencia", marca los links
  -- como enviados y pasa a Comenzó. Los WhatsApp se agendan a mano, después.
  perfil_activado_at  timestamptz,
  links_enviados_at   timestamptz,
  wpp_caro_at         timestamptz,
  wpp_orne_at         timestamptz,
  importado           boolean not null default false,
  actualizado_por     text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index reclu_procesos_etapa on public.reclu_procesos (etapa, pais);
create unique index reclu_procesos_postulacion on public.reclu_procesos (postulacion_id) where postulacion_id is not null;

-- 2. Historial de pasos: nunca se borra --------------------------------------
-- Cada cambio de etapa es una fila. De acá salen las métricas: cuánto tarda
-- cada paso y el total de la propuesta al ingreso.
create table public.reclu_movimientos (
  id          uuid primary key default gen_random_uuid(),
  proceso_id  uuid not null references public.reclu_procesos(id) on delete cascade,
  de_etapa    text,
  a_etapa     text not null,
  motivo      text,
  hecho_por   text not null,
  created_at  timestamptz not null default now()
);
create index reclu_movimientos_proceso on public.reclu_movimientos (proceso_id, created_at);

-- 3. Evaluación de la entrevista (reemplaza el xlsx por persona) -------------
-- Se guarda sola mientras la completan.
create table public.reclu_entrevistas (
  proceso_id      uuid primary key references public.reclu_procesos(id) on delete cascade,
  requisitos      jsonb not null default '[]',   -- [1 cumple / 0 no cumple] x 3
  preguntas       jsonb not null default '[]',   -- [0 Bien / 1 A revisar / 2 Mal] x 10
  observaciones   jsonb not null default '[]',   -- texto por pregunta
  decision_final  text check (decision_final in ('avanza', 'en_duda', 'no_avanza')),
  actualizado_por text,
  updated_at      timestamptz not null default now()
);

-- updated_at al día solo, igual que en el resto de las tablas de la Matrix
-- (misma función set_updated_at que ya existe).
create trigger reclu_procesos_updated_at before update on public.reclu_procesos
  for each row execute function public.set_updated_at();
create trigger reclu_entrevistas_updated_at before update on public.reclu_entrevistas
  for each row execute function public.set_updated_at();

-- Lectura y escritura para el equipo logueado. Sin borrar: lo que se cargó mal
-- se corrige moviendo o editando, y el historial queda.
alter table public.reclu_procesos    enable row level security;
alter table public.reclu_movimientos enable row level security;
alter table public.reclu_entrevistas enable row level security;
create policy "auth lee reclu_procesos"      on public.reclu_procesos    for select to authenticated using (true);
create policy "auth agrega reclu_procesos"   on public.reclu_procesos    for insert to authenticated with check (true);
create policy "auth edita reclu_procesos"    on public.reclu_procesos    for update to authenticated using (true) with check (true);
create policy "auth lee reclu_movimientos"   on public.reclu_movimientos for select to authenticated using (true);
create policy "auth agrega reclu_movimientos" on public.reclu_movimientos for insert to authenticated with check (true);
create policy "auth lee reclu_entrevistas"   on public.reclu_entrevistas for select to authenticated using (true);
create policy "auth agrega reclu_entrevistas" on public.reclu_entrevistas for insert to authenticated with check (true);
create policy "auth edita reclu_entrevistas" on public.reclu_entrevistas for update to authenticated using (true) with check (true);

-- 4. Decisiones de la bandeja: motivo de lista + comentario aparte ----------
-- Hoy la tabla tiene 0 filas, así que el cambio no afecta nada guardado.
alter table public.postulacion_decisiones drop constraint postulacion_decisiones_motivo_check;
alter table public.postulacion_decisiones add constraint postulacion_decisiones_motivo_check check (length(trim(motivo)) >= 2);
alter table public.postulacion_decisiones add column comentario text;
