-- Devolución con demora: el mail espera en la cola hasta salir_desde (3 h
-- después, nunca de noche) y se puede frenar desde la ficha mientras tanto.
-- Aplicada el 17/12/2026 con OK de Caro, antes de mergear el código.
alter table public.reclu_mails add column if not exists salir_desde timestamptz;
comment on column public.reclu_mails.salir_desde is 'Antes de esta hora el mail no se le pasa al script (devolución: 3 h después, nunca de noche). Null = sale enseguida.';

-- Frenar un mail que todavía no salió. Función y no política de UPDATE: así
-- desde la Matrix solo se puede pasar de pendiente a cancelado, nada más.
create or replace function public.cancelar_mail_pendiente(p_id uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  update public.reclu_mails set estado = 'cancelado'
  where id = p_id and estado = 'pendiente'
  returning true;
$$;
revoke all on function public.cancelar_mail_pendiente(uuid) from public, anon;
grant execute on function public.cancelar_mail_pendiente(uuid) to authenticated;
