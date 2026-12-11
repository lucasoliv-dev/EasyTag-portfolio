-- Fase de desenvolvimento: todo mundo com acesso e nada é apagado.
-- Para lançar os planos: update public.config set fase_gratis = false;
-- e dar 7 dias a partir do lançamento: update public.contas set teste_ate = now() + interval '7 days';
create table public.config (
  id boolean primary key default true check (id),
  fase_gratis boolean not null default true
);
insert into public.config default values;
alter table public.config enable row level security;
create policy "todos leem a config" on public.config for select to anon, authenticated using (true);
revoke all on public.config from anon, authenticated;
grant select on public.config to anon, authenticated;

create or replace function public.tem_acesso() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select fase_gratis from public.config)
    or exists (
      select 1 from public.contas c
      where c.user_id = (select auth.uid())
        and (c.teste_ate > now() or coalesce(c.ativo_ate > now(), false))
    );
$$;

create or replace function public.apagar_historico_sem_acesso() returns integer
language sql security definer set search_path = '' as $$
  with apagadas as (
    delete from public.impressoes i
    using public.contas c
    where c.user_id = i.user_id
      and not (select fase_gratis from public.config)
      and c.teste_ate < now()
      and (c.ativo_ate is null or c.ativo_ate < now() - interval '5 days')
    returning 1
  )
  select count(*)::integer from apagadas;
$$;
