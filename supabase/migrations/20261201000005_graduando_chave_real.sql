-- 0.32.588 (dono, 01/12/2026: "quando eu tento colocar a carteira real dá erro 500"): a 0.32.587 criou a chave pessoal
-- graduando_private_key (REAL do Graduando) sem liberar o nome na regra do cofre, e o banco recusava a gravação. Só libera o
-- nome novo; nada é apagado. Toda chave pessoal nova entra nesta regra (tests/test_graduando.py confere).
alter table public.user_secrets drop constraint if exists user_secrets_nome_check;
alter table public.user_secrets add constraint user_secrets_nome_check check (
  nome in ('solanatracker_api_key', 'pumpportal_api_key', 'wallet_private_key', 'rpc_url', 'jupiter_api_key',
           'telegram_bot_token', 'telegram_chat_id', 'bnb_private_key', 'hood_private_key',
           'youtube_client_id', 'youtube_client_secret', 'youtube_refresh_token',
           'ctrader_client_id', 'ctrader_client_secret', 'ctrader_tokens', 'graduando_private_key')
);
