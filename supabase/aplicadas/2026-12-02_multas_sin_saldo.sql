-- Talent, 2026-12-02. Se aplica DESPUÉS del merge que deja de leer saldo
-- (si no, Reclutamiento falla al pedir la columna).
-- Criterio nuevo: se paga la multa completa; retenido = honorarios retenidos
-- aparte, que se liberan contra factura. saldo ya no tiene sentido.
alter table public.multas drop column saldo;

-- Honorarios retenidos de cada caso (no se tocan montos, fechas ni notas).
update public.multas m set retenido = v.ret
  from (values
    ('8455', 9009.00), ('16568', 13702.70), ('79521', 145000.00), ('101856', 341000.00),
    ('66971', 147000.00), ('76709', 78000.00), ('100761', 253500.00), ('124497', 0.00)
  ) as v(tid, ret)
 where m.therapist_id = v.tid;
