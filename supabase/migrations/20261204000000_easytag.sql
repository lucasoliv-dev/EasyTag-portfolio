-- EasyTag: contas (teste grátis / assinatura) e histórico de impressões.
-- O PDF do inbound nunca chega aqui: só o que foi impresso.

-- ------------------------------------------------------------ contas
create table public.contas (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  criado_em timestamptz not null default now(),
  -- 7 dias grátis a partir do primeiro login
  teste_ate timestamptz not null default now() + interval '7 days',
  -- assinatura (preenchido só pelo servidor, pelo aviso do meio de pagamento)
  plano text check (plano in ('mensal', 'trimestral', 'semestral', 'anual')),
  meio_pagamento text,
  assinatura_status text,
  assinatura_id text unique,
  -- acesso pago vale até aqui (próxima cobrança + folga)
  ativo_ate timestamptz,
  ebook_enviado_em timestamptz,
  atualizado_em timestamptz not null default now()
);
create index contas_email_idx on public.contas (lower(email));

alter table public.contas enable row level security;
-- o usuário só lê a própria conta; quem escreve é o servidor (service role)
create policy "lê a própria conta" on public.contas
  for select to authenticated using ((select auth.uid()) = user_id);

-- Toda pessoa que entra pela primeira vez ganha a conta com 7 dias grátis.
create function public.criar_conta() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.contas (user_id, email) values (new.id, coalesce(new.email, ''))
  on conflict (user_id) do nothing;
  return new;
end $$;
revoke execute on function public.criar_conta() from public, anon, authenticated;
create trigger ao_criar_usuario after insert on auth.users
  for each row execute function public.criar_conta();

-- Tem acesso: ainda no teste ou com assinatura em dia. Só responde pela
-- própria conta (não dá para perguntar sobre outra pessoa).
create function public.tem_acesso() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.contas c
    where c.user_id = (select auth.uid())
      and (c.teste_ate > now() or coalesce(c.ativo_ate > now(), false))
  );
$$;
revoke execute on function public.tem_acesso() from public, anon;
grant execute on function public.tem_acesso() to authenticated;

-- ------------------------------------------------------------ histórico
create table public.impressoes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  criado_em timestamptz not null default now(),
  tipo text not null check (tipo in ('envio', 'validade', 'fragil')),
  -- número do envio Full (do PDF, ou digitado em frágil/validade); pode faltar
  envio text check (char_length(envio) <= 30),
  observacao text check (char_length(observacao) <= 300),
  formato text not null check (formato in ('pdf', 'zpl')),
  modelo text not null check (char_length(modelo) <= 30),
  etiquetas integer not null check (etiquetas between 1 and 100000),
  -- validade impressa (aba Validade): data e lote
  validade date,
  lote text check (char_length(lote) <= 20)
);
create index impressoes_user_criado_idx on public.impressoes (user_id, criado_em desc);

create table public.impressao_itens (
  id bigint generated always as identity primary key,
  impressao_id uuid not null references public.impressoes (id) on delete cascade,
  codigo_ml text not null check (char_length(codigo_ml) <= 30),
  sku text not null default '' check (char_length(sku) <= 60),
  nome text not null default '' check (char_length(nome) <= 300),
  quantidade integer not null check (quantidade between 1 and 100000),
  validade date
);
create index impressao_itens_impressao_idx on public.impressao_itens (impressao_id);

alter table public.impressoes enable row level security;
alter table public.impressao_itens enable row level security;

create policy "lê as próprias impressões" on public.impressoes
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "grava impressão com acesso" on public.impressoes
  for insert to authenticated
  with check ((select auth.uid()) = user_id and (select public.tem_acesso()));

create policy "lê os próprios itens" on public.impressao_itens
  for select to authenticated using (
    exists (select 1 from public.impressoes i where i.id = impressao_id and i.user_id = (select auth.uid()))
  );
create policy "grava itens das próprias impressões" on public.impressao_itens
  for insert to authenticated with check (
    exists (select 1 from public.impressoes i where i.id = impressao_id and i.user_id = (select auth.uid()))
  );

-- Grava a impressão e os itens de uma vez (tudo ou nada). Roda com as
-- permissões de quem chama: as políticas acima continuam valendo.
create function public.registrar_impressao(dados jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  novo uuid;
begin
  insert into public.impressoes (tipo, envio, observacao, formato, modelo, etiquetas, validade, lote)
  values (
    dados->>'tipo',
    nullif(trim(dados->>'envio'), ''),
    nullif(trim(dados->>'observacao'), ''),
    dados->>'formato',
    dados->>'modelo',
    (dados->>'etiquetas')::integer,
    nullif(dados->>'validade', '')::date,
    nullif(trim(dados->>'lote'), '')
  )
  returning id into novo;

  insert into public.impressao_itens (impressao_id, codigo_ml, sku, nome, quantidade, validade)
  select novo, i->>'codigoMl', coalesce(i->>'sku', ''), coalesce(i->>'nome', ''),
         (i->>'quantidade')::integer, nullif(i->>'validade', '')::date
  from jsonb_array_elements(coalesce(dados->'itens', '[]'::jsonb)) as i;

  return novo;
end $$;
revoke execute on function public.registrar_impressao(jsonb) from public, anon;
grant execute on function public.registrar_impressao(jsonb) to authenticated;

-- ------------------------------------------------------------ limpeza
-- Sem acesso, o histórico some: teste que acabou sem assinatura, ou
-- assinatura que terminou (cancelada ou sem pagamento) há mais de 5 dias.
create function public.apagar_historico_sem_acesso() returns integer
language sql security definer set search_path = '' as $$
  with apagadas as (
    delete from public.impressoes i
    using public.contas c
    where c.user_id = i.user_id
      and c.teste_ate < now()
      and (c.ativo_ate is null or c.ativo_ate < now() - interval '5 days')
    returning 1
  )
  select count(*)::integer from apagadas;
$$;
revoke execute on function public.apagar_historico_sem_acesso() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.schedule('easytag-apagar-historico', '17 6 * * *', $$select public.apagar_historico_sem_acesso()$$);
