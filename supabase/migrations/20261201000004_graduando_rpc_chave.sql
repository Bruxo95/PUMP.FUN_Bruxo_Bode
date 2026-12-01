-- 0.32.586 (pedido do dono, 01/12/2026): RPC próprio do Graduando (graduando_rpc_url) como chave do sistema, salva só na tela do
-- Graduando. Com ela, o Graduando não usa o RPC do sistema (o do BOOST). Toda chave do sistema nova entra nesta regra
-- (tests/test_jev.py confere).
alter table public.app_secrets drop constraint if exists app_secrets_nome_check;
alter table public.app_secrets add constraint app_secrets_nome_check check (
  nome in ('solanatracker_api_key', 'pumpportal_api_key', 'jupiter_api_key', 'rpc_url', 'jev_api_key', 'nodereal_bnb_key',
           'coingecko_key', 'alchemy_api_key', 'graduando_rpc_url')
);
