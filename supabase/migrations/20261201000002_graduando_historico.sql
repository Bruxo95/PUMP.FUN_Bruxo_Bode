-- 0.32.583 (pedido do dono, 01/12/2026: "o estudo tem que ficar salvo, como no BOOST"): histórico do Graduando. Uma linha por
-- token que passou de 50% da curva da pump.fun e terminou o acompanhamento (graduou e foi seguido por 15 min, ou parou): % da
-- curva em cada faixa, preço em cada faixa, se graduou, preço na graduação, 2 min depois, topo e fundo em 10 min. Base do Estudo
-- da tela, lida de volta quando o servidor sobe (o estudo não zera no deploy). Só dados públicos de token, nada de usuário.
-- Só o servidor lê e grava (RLS ligado, sem política para o navegador). Fica 14 dias aqui; o resto vai para o arquivo da VPS
-- (app/arquivo.py, SPECS), como os outros históricos que crescem.
create table if not exists public.graduando_historico (
  mint text primary key,
  symbol text,
  t0 timestamptz not null,                  -- criação do token
  fim timestamptz not null,                 -- fim do acompanhamento (hora do registro)
  graduou boolean not null default false,
  peak numeric,                             -- maior % da curva vista
  dados jsonb not null default '{}'::jsonb  -- registro completo (faixas, preços, tempos)
);
create index if not exists graduando_historico_fim on public.graduando_historico (fim desc);
alter table public.graduando_historico enable row level security;
revoke all on public.graduando_historico from anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'leitor_ia') then
    grant select on public.graduando_historico to leitor_ia;
    create policy "leitor_ia: ler" on public.graduando_historico for select to leitor_ia using (true);
  end if;
end $$;
