-- 0.32.570 (pedido do dono no chat, 30/11 09:59: "a REAL entra junto com a fictícia e sai pelas regras de stop, para ter uma
-- tentativa de ganho"): só na conta dele, pela tabela settings_overrides (aplicada pelo servidor). "REAL usa regras próprias"
-- desligado = a entrada da REAL é a da fictícia (mesmo token, mesma hora); "REAL segue a fictícia" desligado = a REAL sai pelos
-- stops do BOOST no preço que ela pagou. Não liga a Execução real nem o BOOST real.
insert into public.settings_overrides (user_id, settings, motivo)
values ('06d5f047-6ef2-4695-ae58-d83913abc3e9',
        '{"pump_bmr_on": false, "pump_bm_real_follow": false}'::jsonb,
        'BOOST: REAL entra junto com a fictícia e sai pelos stops dela (pedido no chat, 30/11)');
