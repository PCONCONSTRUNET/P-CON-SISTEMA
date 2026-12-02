-- Atualiza título do teste push para P-CON CONSTRUNET
CREATE OR REPLACE FUNCTION public.send_test_admin_push(p_subscription_id text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_secret text;
  v_req_id bigint;
  v_sub_ids jsonb := '[]'::jsonb;
  v_payload jsonb;
BEGIN
  SELECT decrypted_secret INTO v_secret
  FROM vault.decrypted_secrets
  WHERE name = 'PUSH_WEBHOOK_SECRET'
  LIMIT 1;

  IF v_secret IS NULL OR btrim(v_secret) = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'PUSH_WEBHOOK_SECRET não configurado no banco.');
  END IF;

  IF NULLIF(btrim(p_subscription_id), '') IS NOT NULL THEN
    v_sub_ids := jsonb_build_array(btrim(p_subscription_id));
  END IF;

  v_payload := jsonb_build_object(
    'subscriptionIds', v_sub_ids,
    'record', jsonb_build_object(
      'id', gen_random_uuid(),
      'title', 'P-CON CONSTRUNET',
      'message', 'Teste concluído! Suas notificações push via OneSignal estão funcionando.',
      'category', 'general',
      'type', 'test',
      'metadata', jsonb_build_object('source', 'manual_test')
    )
  );

  SELECT net.http_post(
    url := 'https://www.pconassinantes.site/api/send-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-push-secret', v_secret
    ),
    body := v_payload,
    timeout_milliseconds := 8000
  ) INTO v_req_id;

  RETURN jsonb_build_object('ok', true, 'request_id', v_req_id);
END;
$$;
