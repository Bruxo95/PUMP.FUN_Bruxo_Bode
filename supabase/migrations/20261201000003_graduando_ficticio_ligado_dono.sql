-- 0.32.584 (pedido do dono no chat, 01/12: "deixe já o fictício ligado desse Graduando, funcionando"): liga o Comprar sozinho do
-- Graduando (carteira FICTÍCIA própria do Graduando; esta aba não tem REAL) só na conta do dono, pela tabela settings_overrides
-- (aplicada pelo servidor ao carregar a conta, uma vez). O repositório é público: em vez do e-mail, o user_id vem da linha do
-- ajuste de 29/10 da conta dele ("tudo que é fictício ligado"), que já está no banco. As outras contas não mudam.
insert into public.settings_overrides (user_id, settings, motivo)
select o.user_id,
       '{"pump_gr_on": true, "pump_gr_watch_on": true}'::jsonb,
       'Graduando: comprar sozinho na carteira fictícia própria ligado (pedido no chat, 01/12)'
from public.settings_overrides o
where o.motivo = 'pedido do dono (29/10): tudo que é fictício ligado, tudo que é real desligado'
order by o.id
limit 1;
