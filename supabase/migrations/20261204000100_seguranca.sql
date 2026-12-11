-- LGPD: a pessoa apaga a própria conta; conta e histórico vão junto (cascade).
create function public.apagar_minha_conta() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'sem login';
  end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke execute on function public.apagar_minha_conta() from public, anon;
grant execute on function public.apagar_minha_conta() to authenticated;

-- Defesa extra além do RLS: visitante sem login não toca em nada; quem
-- está logado só lê e grava (nunca altera nem apaga direto).
revoke all on public.contas, public.impressoes, public.impressao_itens from anon;
revoke all on public.contas from authenticated;
grant select on public.contas to authenticated;
revoke all on public.impressoes, public.impressao_itens from authenticated;
grant select, insert on public.impressoes, public.impressao_itens to authenticated;
revoke all on sequence public.impressao_itens_id_seq from anon;
