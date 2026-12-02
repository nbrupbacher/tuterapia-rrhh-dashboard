-- Talent, 2026-12-02. Aplicada antes del merge: solo agrega columnas.
alter table public.multas add column if not exists no_pago_el date null, add column if not exists no_pago_por text null;
comment on column public.multas.no_pago_el is 'Fecha en que Talent marcó que no pagó la multa (Talent, 2026-12-02). Sale de Por cobrar.';
comment on column public.multas.retenido is 'Honorarios retenidos hasta que pague la multa completa; se liberan contra factura. No se descuentan de la multa (criterio 2026-12-02).';
