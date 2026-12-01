-- 0.32.583 (pedido do dono, 01/12/2026): carteira FICTÍCIA própria do Graduando (app/graduando.py), separada da fictícia comum
-- (pump_positions/pump_trades) para nunca ocupar token, vaga ou saldo do BOOST. Uma linha por usuário: saldo, posições abertas e
-- os últimos trades. Só o servidor lê e grava (RLS ligado e sem política para o navegador); toda consulta filtra por user_id.
create table if not exists public.graduando_carteira (
  user_id uuid primary key references auth.users(id) on delete cascade,
  dados jsonb not null default '{}'::jsonb,
  atualizado timestamptz not null default now()
);
alter table public.graduando_carteira enable row level security;
revoke all on public.graduando_carteira from anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'leitor_ia') then
    grant select on public.graduando_carteira to leitor_ia;
    create policy "leitor_ia: ler" on public.graduando_carteira for select to leitor_ia using (true);
  end if;
end $$;
