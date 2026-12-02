-- ============================================================================
-- Migration: Push OneSignal completo (vendas, faturas manuais/automáticas,
--            pagamentos únicos/parciais e agendamentos de cobrança configurados)
-- ============================================================================

-- 1. Garantir deduplicação de notificações de pagamento antes de inserir
CREATE OR REPLACE FUNCTION public.fn_dedup_admin_notification_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.type = 'payment_received'
     AND COALESCE(NEW.metadata->>'payment_id', '') <> '' THEN
    IF EXISTS (
      SELECT 1
      FROM public.admin_notifications an
      WHERE an.type = 'payment_received'
        AND an.metadata->>'payment_id' = NEW.metadata->>'payment_id'
        AND an.created_at > now() - interval '10 minutes'
    ) THEN
      RETURN NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_dedup_admin_notification ON public.admin_notifications;
CREATE TRIGGER trg_dedup_admin_notification
  BEFORE INSERT ON public.admin_notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_dedup_admin_notification_payment();


-- 2. Webhook de Push real via Vercel (/api/send-push) protegido por Vault secret
CREATE OR REPLACE FUNCTION public.fn_push_on_admin_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_secret text;
  v_payload jsonb;
BEGIN
  SELECT decrypted_secret INTO v_secret
  FROM vault.decrypted_secrets
  WHERE name = 'PUSH_WEBHOOK_SECRET'
  LIMIT 1;

  IF v_secret IS NULL OR btrim(v_secret) = '' THEN
    RAISE WARNING '[push-webhook] PUSH_WEBHOOK_SECRET nao encontrado no Vault.';
    RETURN NEW;
  END IF;

  v_payload := jsonb_build_object(
    'record', jsonb_build_object(
      'id', NEW.id,
      'title', NEW.title,
      'message', NEW.message,
      'category', NEW.category,
      'type', NEW.type,
      'metadata', COALESCE(NEW.metadata, '{}'::jsonb)
    )
  );

  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'net' AND p.proname = 'http_post'
  ) THEN
    PERFORM net.http_post(
      url := 'https://www.pconassinantes.site/api/send-push',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-push-secret', v_secret
      ),
      body := v_payload,
      timeout_milliseconds := 5000
    );
  END IF;

  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    RAISE WARNING '[push-webhook] Falha nao-bloqueante ao enfileirar push: %', SQLERRM;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_push_on_admin_notification ON public.admin_notifications;
CREATE TRIGGER trg_push_on_admin_notification
  AFTER INSERT ON public.admin_notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_push_on_admin_notification();


-- 3. Trigger completo para TODAS as vendas / pagamentos (assinatura, único, manual, parcial)
CREATE OR REPLACE FUNCTION public.fn_notify_payment_received()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_client_id uuid;
  v_client_name text;
  v_plan_name text;
  v_link_title text;
  v_formatted_amount text;
  v_method_raw text;
  v_method_label text;
  v_title text;
  v_message text;
  v_context text;
BEGIN
  IF NOT (
    (TG_OP = 'INSERT' AND NEW.status = 'paid') OR
    (TG_OP = 'UPDATE' AND NEW.status = 'paid' AND (OLD.status IS DISTINCT FROM 'paid' OR OLD.status IS NULL))
  ) THEN
    RETURN NEW;
  END IF;

  IF COALESCE(NEW.amount, 0) <= 0 THEN
    RETURN NEW;
  END IF;

  -- Evita duplicidade para o mesmo pagamento
  IF EXISTS (
    SELECT 1
    FROM public.admin_notifications an
    WHERE an.type = 'payment_received'
      AND an.metadata->>'payment_id' = NEW.id::text
  ) THEN
    RETURN NEW;
  END IF;

  -- 1) Assinatura + cliente
  IF NEW.subscription_id IS NOT NULL THEN
    SELECT s.plan_name, c.id, c.name
    INTO v_plan_name, v_client_id, v_client_name
    FROM public.subscriptions s
    LEFT JOIN public.clients c ON c.id = s.client_id
    WHERE s.id = NEW.subscription_id
    LIMIT 1;
  END IF;

  -- 2) Cliente direto
  IF NEW.client_id IS NOT NULL AND (v_client_id IS NULL OR v_client_name IS NULL) THEN
    SELECT id, name
    INTO v_client_id, v_client_name
    FROM public.clients
    WHERE id = NEW.client_id
    LIMIT 1;
  END IF;

  -- 3) Pagamento pai (parcial)
  IF v_client_name IS NULL AND NEW.parent_payment_id IS NOT NULL THEN
    SELECT p.client_id, COALESCE(c.name, NULL), COALESCE(p.description, NULL)
    INTO v_client_id, v_client_name, v_link_title
    FROM public.payments p
    LEFT JOIN public.clients c ON c.id = p.client_id
    WHERE p.id = NEW.parent_payment_id
    LIMIT 1;
  END IF;

  -- 4) Link avulso (pode não ter client_id cadastrado)
  IF NEW.payment_link_id IS NOT NULL THEN
    SELECT COALESCE(v_client_name, pl.payer_name), COALESCE(v_link_title, pl.title)
    INTO v_client_name, v_link_title
    FROM public.payment_links pl
    WHERE pl.id = NEW.payment_link_id
    LIMIT 1;
  END IF;

  -- 5) Link de assinatura
  IF v_client_name IS NULL AND NEW.subscription_link_id IS NOT NULL THEN
    SELECT spl.client_id, c.name, COALESCE(v_plan_name, s.plan_name)
    INTO v_client_id, v_client_name, v_plan_name
    FROM public.subscription_payment_links spl
    LEFT JOIN public.subscriptions s ON s.id = spl.subscription_id
    LEFT JOIN public.clients c ON c.id = spl.client_id
    WHERE spl.id = NEW.subscription_link_id
    LIMIT 1;
  END IF;

  -- 6) Proposta
  IF v_client_name IS NULL AND NEW.proposal_id IS NOT NULL THEN
    SELECT client_name, COALESCE(v_link_title, title)
    INTO v_client_name, v_link_title
    FROM public.proposals
    WHERE id = NEW.proposal_id
    LIMIT 1;
  END IF;

  v_formatted_amount := REPLACE(TO_CHAR(NEW.amount, 'FM9999990.00'), '.', ',');
  v_method_raw := upper(COALESCE(NULLIF(btrim(NEW.payment_method), ''), 'PIX'));
  v_method_label := CASE
    WHEN v_method_raw IN ('CREDIT_CARD', 'CARTAO', 'CARTÃO', 'CARD') THEN 'Cartão'
    WHEN v_method_raw = 'MANUAL' THEN 'Manual'
    WHEN v_method_raw = 'PIX' THEN 'PIX'
    ELSE COALESCE(NULLIF(btrim(NEW.payment_method), ''), 'PIX')
  END;

  v_context := NULLIF(
    btrim(
      COALESCE(
        NULLIF(btrim(v_plan_name), ''),
        NULLIF(btrim(v_link_title), ''),
        NULLIF(regexp_replace(COALESCE(NEW.description, ''), '^Cobrança\s*-\s*', '', 'i'), '')
      )
    ),
    ''
  );

  IF NEW.subscription_id IS NOT NULL THEN
    v_title := 'Nova Venda — Assinatura Paga 💰';
  ELSIF NEW.parent_payment_id IS NOT NULL THEN
    v_title := 'Pagamento Parcial Recebido 💰';
  ELSE
    v_title := 'Pagamento Recebido 💰';
  END IF;

  v_message :=
    COALESCE(NULLIF(btrim(v_client_name), ''), 'Cliente') ||
    ' pagou R$ ' || v_formatted_amount ||
    ' (' || v_method_label || ')' ||
    CASE WHEN v_context IS NOT NULL THEN ' referente a ' || v_context ELSE '' END ||
    '.';

  INSERT INTO public.admin_notifications (
    title,
    message,
    category,
    type,
    metadata
  ) VALUES (
    v_title,
    v_message,
    'payments',
    'payment_received',
    jsonb_build_object(
      'payment_id', NEW.id,
      'client_id', COALESCE(v_client_id, NEW.client_id),
      'subscription_id', NEW.subscription_id,
      'payment_link_id', NEW.payment_link_id,
      'amount', NEW.amount,
      'payment_method', v_method_label
    )
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_payment_received ON public.payments;
CREATE TRIGGER trg_notify_payment_received
  AFTER INSERT OR UPDATE ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_notify_payment_received();


-- 4. Fallback caso alguma fatura em invoices seja marcada manualmente como 'paid'
CREATE OR REPLACE FUNCTION public.fn_notify_invoice_paid()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_client_name text;
  v_formatted_amount text;
BEGIN
  IF NOT (
    (TG_OP = 'INSERT' AND NEW.status = 'paid') OR
    (TG_OP = 'UPDATE' AND NEW.status = 'paid' AND (OLD.status IS DISTINCT FROM 'paid' OR OLD.status IS NULL))
  ) THEN
    RETURN NEW;
  END IF;

  IF NEW.payment_id IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.admin_notifications an
    WHERE an.type = 'payment_received'
      AND an.metadata->>'payment_id' = NEW.payment_id::text
  ) THEN
    RETURN NEW;
  END IF;

  SELECT name INTO v_client_name
  FROM public.clients
  WHERE id = NEW.client_id
  LIMIT 1;

  v_formatted_amount := REPLACE(TO_CHAR(COALESCE(NEW.amount, 0), 'FM9999990.00'), '.', ',');

  INSERT INTO public.admin_notifications (
    title,
    message,
    category,
    type,
    metadata
  ) VALUES (
    'Fatura Paga 💰',
    COALESCE(v_client_name, 'Cliente') ||
      CASE WHEN NULLIF(btrim(NEW.number), '') IS NOT NULL THEN ' — Fatura ' || NEW.number ELSE '' END ||
      ' marcada como paga (R$ ' || v_formatted_amount || ').',
    'payments',
    'payment_received',
    jsonb_build_object(
      'invoice_id', NEW.id,
      'payment_id', NEW.payment_id,
      'client_id', NEW.client_id,
      'amount', NEW.amount
    )
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_invoice_paid ON public.invoices;
CREATE TRIGGER trg_notify_invoice_paid
  AFTER INSERT OR UPDATE ON public.invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_notify_invoice_paid();


-- 5. Cobranças de cliente e vencimentos conforme configuração (BRT consistente)
CREATE OR REPLACE FUNCTION public.fn_check_expiring_subscriptions_and_notify()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  sub_record RECORD;
  pay_record RECORD;
  today_date date;
  v_type text;
  v_title text;
  v_message text;
  v_d5_active boolean := true;
  v_d0_active boolean := true;
  v_overdue_active boolean := true;
  v_amount_fmt text;
BEGIN
  today_date := (timezone('America/Sao_Paulo', now()))::date;

  -- Respeita ativação dos templates de cobrança configurados
  SELECT
    COALESCE((SELECT is_active FROM public.whatsapp_templates WHERE template_key = 'subscription_reminder' LIMIT 1), true),
    COALESCE((SELECT is_active FROM public.whatsapp_templates WHERE template_key = 'due_today' LIMIT 1), true),
    COALESCE((SELECT is_active FROM public.whatsapp_templates WHERE template_key = 'overdue_1_day' LIMIT 1), true)
  INTO v_d5_active, v_d0_active, v_overdue_active;

  -- Assinaturas ativas (D-5, D-3, D-0 e D+1 atraso)
  FOR sub_record IN
    SELECT
      s.id AS subscription_id,
      s.plan_name,
      s.value AS subscription_value,
      c.id AS client_id,
      c.name AS client_name,
      ((timezone('America/Sao_Paulo', s.next_payment))::date - today_date) AS days_remaining
    FROM public.subscriptions s
    JOIN public.clients c ON s.client_id = c.id
    WHERE s.status = 'active'
      AND s.next_payment IS NOT NULL
      AND ((timezone('America/Sao_Paulo', s.next_payment))::date IN (
        today_date - 1,
        today_date,
        today_date + 3,
        today_date + 5
      ))
  LOOP
    v_type := NULL;
    v_amount_fmt := REPLACE(TO_CHAR(COALESCE(sub_record.subscription_value, 0), 'FM9999990.00'), '.', ',');

    IF sub_record.days_remaining = 0 AND v_d0_active THEN
      v_type := 'subscription_expires_today';
      v_title := 'Cobrança Vence Hoje 📅';
      v_message := sub_record.client_name || ' (' || COALESCE(sub_record.plan_name, 'Assinatura') || ' · R$ ' || v_amount_fmt || ') vence hoje.';
    ELSIF sub_record.days_remaining = 3 THEN
      v_type := 'subscription_expires_in_3_days';
      v_title := 'Assinatura Vence em 3 Dias ⏳';
      v_message := sub_record.client_name || ' (' || COALESCE(sub_record.plan_name, 'Assinatura') || ' · R$ ' || v_amount_fmt || ') vence em 3 dias.';
    ELSIF sub_record.days_remaining = 5 AND v_d5_active THEN
      v_type := 'subscription_expires_in_5_days';
      v_title := 'Lembrete de Cobrança (D-5) ⏳';
      v_message := sub_record.client_name || ' (' || COALESCE(sub_record.plan_name, 'Assinatura') || ' · R$ ' || v_amount_fmt || ') vence em 5 dias.';
    ELSIF sub_record.days_remaining = -1 AND v_overdue_active THEN
      v_type := 'payment_overdue';
      v_title := 'Cobrança em Atraso (D+1) 🚨';
      v_message := sub_record.client_name || ' (' || COALESCE(sub_record.plan_name, 'Assinatura') || ' · R$ ' || v_amount_fmt || ') venceu ontem e está pendente.';
    END IF;

    IF v_type IS NOT NULL AND NOT EXISTS (
      SELECT 1
      FROM public.admin_notifications an
      WHERE an.type = v_type
        AND (an.metadata->>'subscription_id') = sub_record.subscription_id::text
        AND (timezone('America/Sao_Paulo', an.created_at))::date = today_date
    ) THEN
      INSERT INTO public.admin_notifications (
        title, message, category, type, metadata
      ) VALUES (
        v_title,
        v_message,
        'payments',
        v_type,
        jsonb_build_object(
          'subscription_id', sub_record.subscription_id,
          'client_id', sub_record.client_id,
          'amount', sub_record.subscription_value,
          'days_remaining', sub_record.days_remaining
        )
      );
    END IF;
  END LOOP;

  -- Cobranças únicas avulsas pendentes com due_date hoje (D-0) ou vencidas ontem (D+1)
  FOR pay_record IN
    SELECT
      p.id AS payment_id,
      p.client_id,
      COALESCE(c.name, 'Cliente') AS client_name,
      p.amount,
      p.description,
      ((timezone('America/Sao_Paulo', p.due_date))::date - today_date) AS days_remaining
    FROM public.payments p
    LEFT JOIN public.clients c ON c.id = p.client_id
    WHERE p.subscription_id IS NULL
      AND p.status IN ('pending', 'overdue')
      AND COALESCE(p.is_partial_attempt, false) = false
      AND COALESCE(p.amount, 0) > 0
      AND p.due_date IS NOT NULL
      AND ((timezone('America/Sao_Paulo', p.due_date))::date IN (today_date - 1, today_date))
  LOOP
    v_type := NULL;
    v_amount_fmt := REPLACE(TO_CHAR(COALESCE(pay_record.amount, 0), 'FM9999990.00'), '.', ',');

    IF pay_record.days_remaining = 0 AND v_d0_active THEN
      v_type := 'single_payment_due_today';
      v_title := 'Cobrança Única Vence Hoje 📅';
      v_message := pay_record.client_name || ' possui cobrança de R$ ' || v_amount_fmt || ' vencendo hoje.';
    ELSIF pay_record.days_remaining = -1 AND v_overdue_active THEN
      v_type := 'payment_overdue';
      v_title := 'Cobrança Única em Atraso 🚨';
      v_message := pay_record.client_name || ' possui cobrança de R$ ' || v_amount_fmt || ' vencida ontem.';
    END IF;

    IF v_type IS NOT NULL AND NOT EXISTS (
      SELECT 1
      FROM public.admin_notifications an
      WHERE an.type = v_type
        AND (an.metadata->>'payment_id') = pay_record.payment_id::text
        AND (timezone('America/Sao_Paulo', an.created_at))::date = today_date
    ) THEN
      INSERT INTO public.admin_notifications (
        title, message, category, type, metadata
      ) VALUES (
        v_title,
        v_message,
        'payments',
        v_type,
        jsonb_build_object(
          'payment_id', pay_record.payment_id,
          'client_id', pay_record.client_id,
          'amount', pay_record.amount,
          'days_remaining', pay_record.days_remaining
        )
      );
    END IF;
  END LOOP;
END;
$$;


-- 6. Sincronização automática do pg_cron conforme whatsapp_settings & email_settings
CREATE OR REPLACE FUNCTION public.fn_sync_configured_reminder_crons()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wa_hour int := 9;
  v_wa_min int := 30;
  v_wa_utc_hour int;
  v_wa_cron text;

  v_email_enabled boolean := true;
  v_email_hour int := 8;
  v_email_min int := 0;
  v_email_utc_hour int;
  v_email_cron text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    RETURN;
  END IF;

  SELECT
    GREATEST(0, LEAST(23, COALESCE(send_hour, 9))),
    GREATEST(0, LEAST(59, COALESCE(send_minute, 30)))
  INTO v_wa_hour, v_wa_min
  FROM public.whatsapp_settings
  ORDER BY updated_at DESC NULLS LAST, created_at DESC NULLS LAST
  LIMIT 1;

  -- America/Sao_Paulo é UTC-3 fixo
  v_wa_utc_hour := (v_wa_hour + 3) % 24;
  v_wa_cron := format('%s %s * * *', v_wa_min, v_wa_utc_hour);

  SELECT
    COALESCE((SELECT setting_value = 'true' FROM public.email_settings WHERE setting_key = 'auto_send_enabled' LIMIT 1), true),
    GREATEST(0, LEAST(23, COALESCE((SELECT NULLIF(setting_value, '')::int FROM public.email_settings WHERE setting_key = 'reminder_hour' LIMIT 1), 8))),
    GREATEST(0, LEAST(59, COALESCE((SELECT NULLIF(setting_value, '')::int FROM public.email_settings WHERE setting_key = 'reminder_minute' LIMIT 1), 0)))
  INTO v_email_enabled, v_email_hour, v_email_min;

  v_email_utc_hour := (v_email_hour + 3) % 24;
  v_email_cron := format('%s %s * * *', v_email_min, v_email_utc_hour);

  -- Remove jobs antigos/quebrados para recriar no horário exato
  BEGIN PERFORM cron.unschedule('daily-whatsapp-auto-reminders'); EXCEPTION WHEN OTHERS THEN NULL; END;
  BEGIN PERFORM cron.unschedule('daily-expiring-subscriptions-push'); EXCEPTION WHEN OTHERS THEN NULL; END;
  BEGIN PERFORM cron.unschedule('daily-email-billing-reminder'); EXCEPTION WHEN OTHERS THEN NULL; END;
  BEGIN PERFORM cron.unschedule('whatsapp-dda-reminder-job'); EXCEPTION WHEN OTHERS THEN NULL; END;

  PERFORM cron.schedule(
    'daily-whatsapp-auto-reminders',
    v_wa_cron,
    $cmd$SELECT net.http_post(url := 'https://bevahgtmcdicyhjnrylk.supabase.co/functions/v1/whatsapp-auto-reminders', headers := '{"Content-Type":"application/json"}'::jsonb, body := '{"forceRun":true}'::jsonb, timeout_milliseconds := 15000);$cmd$
  );

  PERFORM cron.schedule(
    'daily-expiring-subscriptions-push',
    v_wa_cron,
    'SELECT public.fn_check_expiring_subscriptions_and_notify();'
  );

  IF v_email_enabled THEN
    PERFORM cron.schedule(
      'daily-email-billing-reminder',
      v_email_cron,
      $cmd$SELECT net.http_post(url := 'https://bevahgtmcdicyhjnrylk.supabase.co/functions/v1/email-billing-reminder', headers := '{"Content-Type":"application/json"}'::jsonb, body := '{"forceRun":true}'::jsonb, timeout_milliseconds := 15000);$cmd$
    );
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_trg_sync_reminder_crons()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.fn_sync_configured_reminder_crons();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_whatsapp_reminder_crons ON public.whatsapp_settings;
CREATE TRIGGER trg_sync_whatsapp_reminder_crons
  AFTER INSERT OR UPDATE ON public.whatsapp_settings
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.fn_trg_sync_reminder_crons();

DROP TRIGGER IF EXISTS trg_sync_email_reminder_crons ON public.email_settings;
CREATE TRIGGER trg_sync_email_reminder_crons
  AFTER INSERT OR UPDATE ON public.email_settings
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.fn_trg_sync_reminder_crons();

SELECT public.fn_sync_configured_reminder_crons();


-- 7. RPCs para Testar Push Real (OneSignal via Vercel /api/send-push) sem expor segredos no frontend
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
      'title', 'P-CON Admin — Push Real Ativo 🔔',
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

CREATE OR REPLACE FUNCTION public.get_push_http_status(p_request_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row RECORD;
BEGIN
  SELECT status_code, content::text AS body_text, error_msg, created
  INTO v_row
  FROM net._http_response
  WHERE id = p_request_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ready', false);
  END IF;

  RETURN jsonb_build_object(
    'ready', true,
    'status_code', v_row.status_code,
    'body', v_row.body_text,
    'error_msg', v_row.error_msg
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.send_test_admin_push(text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_push_http_status(bigint) TO anon, authenticated, service_role;
