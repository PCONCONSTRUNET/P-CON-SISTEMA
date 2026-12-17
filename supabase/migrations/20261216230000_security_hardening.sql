-- ============================================================================
-- SECURITY HARDENING — P-CON
--
-- O que esta migração faz:
--   1. Cria a tabela admin_users e a função is_admin() (login real do admin)
--   2. Cria o escopo do Portal do Cliente via header x-client-session
--   3. Reseta TODAS as políticas RLS do schema public:
--        - admin (is_admin) tem acesso total
--        - cliente logado no portal vê só os próprios dados
--        - visitante anônimo não lê nada direto das tabelas
--   4. Cria RPCs públicas e restritas para as páginas de pagamento,
--      contrato e comprovante (só devolvem o registro do link acessado)
--   5. Endurece as RPCs de pagamento que o anon podia usar para dar baixa
--   6. Bloqueia as RPCs administrativas para quem não é admin
--   7. Cria tabela/função de rate limit usada pelas Edge Functions
--   8. Cria o segredo INTERNAL_FUNCTION_SECRET no Vault e passa a enviá-lo
--      nos crons que chamam Edge Functions
--
-- ANTES DE RODAR: leia SEGURANCA-DEPLOY.md na raiz do projeto.
-- ============================================================================


-- ─── 1. ADMIN ───────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.admin_users (
  user_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email      text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = auth.uid()),
    false
  );
$$;


-- ─── 2. ESCOPO DO PORTAL DO CLIENTE ─────────────────────────────────────────

-- Lê um header HTTP da requisição atual (PostgREST expõe em request.headers)
CREATE OR REPLACE FUNCTION public.request_header(p_name text)
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(
    (COALESCE(NULLIF(current_setting('request.headers', true), ''), '{}')::json) ->> lower(p_name),
    ''
  );
$$;

-- client_id do cliente logado no portal (token de sessão no header x-client-session)
CREATE OR REPLACE FUNCTION public.current_portal_client_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT cu.client_id
  FROM public.client_sessions cs
  JOIN public.client_users cu ON cu.id = cs.client_user_id
  WHERE cs.token = public.request_header('x-client-session')
    AND cs.expires_at > now()
  LIMIT 1;
$$;

-- Índice para a checagem de sessão (roda em toda consulta do portal)
CREATE INDEX IF NOT EXISTS idx_client_sessions_token ON public.client_sessions (token);

-- Quem pode agir em nome de um cliente: admin, service_role, o próprio cliente
-- logado no portal, ou quem está com o link de pagamento daquele cliente aberto
-- (token do link enviado no header x-link-token).
CREATE OR REPLACE FUNCTION public.can_act_for_client(p_client_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  -- COALESCE em cada termo: NULL nunca pode virar "liberado"
  SELECT
    COALESCE(public.is_admin(), false)
    OR COALESCE(auth.role(), '') = 'service_role'
    OR COALESCE(p_client_id IS NOT NULL AND public.current_portal_client_id() = p_client_id, false)
    OR COALESCE(
      p_client_id IS NOT NULL
      AND public.request_header('x-link-token') IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.payment_links pl
        WHERE pl.token = public.request_header('x-link-token')
          AND pl.client_id = p_client_id
      ),
      false
    );
$$;


-- ─── 3. RESET DE RLS ────────────────────────────────────────────────────────

DO $$
DECLARE
  t record;
  p record;
BEGIN
  FOR t IN
    SELECT c.relname AS table_name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.table_name);

    FOR p IN
      SELECT policyname FROM pg_policies
      WHERE schemaname = 'public' AND tablename = t.table_name
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', p.policyname, t.table_name);
    END LOOP;

    EXECUTE format(
      'CREATE POLICY "admin_full_access" ON public.%I FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin())',
      t.table_name
    );
  END LOOP;
END $$;

-- Portal do cliente: leitura apenas dos próprios registros
DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['subscriptions', 'payments', 'contracts', 'invoices']
  LOOP
    IF to_regclass('public.' || v_table) IS NOT NULL THEN
      EXECUTE format(
        'CREATE POLICY "portal_client_read_own" ON public.%I FOR SELECT TO anon, authenticated USING (client_id = (SELECT public.current_portal_client_id()))',
        v_table
      );
    END IF;
  END LOOP;
END $$;

CREATE POLICY "portal_client_read_self" ON public.clients
  FOR SELECT TO anon, authenticated
  USING (id = (SELECT public.current_portal_client_id()));

-- Formulário público de indicação (/indicar): só pode INSERIR, nunca ler
DO $$
BEGIN
  IF to_regclass('public.referral_submissions') IS NOT NULL THEN
    EXECUTE 'CREATE POLICY "public_insert_referral_submission" ON public.referral_submissions FOR INSERT TO anon, authenticated WITH CHECK (true)';
  END IF;
END $$;


-- ─── 4. RPCs PÚBLICAS RESTRITAS ─────────────────────────────────────────────

-- Link de pagamento avulso (/pagar/:token e /cobranca/:token)
CREATE OR REPLACE FUNCTION public.public_get_payment_link(p_token text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT to_jsonb(pl) FROM public.payment_links pl WHERE pl.token = p_token LIMIT 1;
$$;

-- Contrato público (/contrato/:id)
CREATE OR REPLACE FUNCTION public.public_get_contract(p_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT to_jsonb(c) || jsonb_build_object(
    'client',
    (SELECT jsonb_build_object('name', cl.name, 'email', cl.email) FROM public.clients cl WHERE cl.id = c.client_id)
  )
  FROM public.contracts c
  WHERE c.id = p_id
  LIMIT 1;
$$;

-- Comprovante público (/c/:id) — mesma lógica que a página fazia no navegador
CREATE OR REPLACE FUNCTION public.public_get_receipt(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v jsonb;
  v_reward jsonb;
BEGIN
  IF to_regclass('public.client_coupons') IS NOT NULL THEN
    EXECUTE 'SELECT to_jsonb(x) FROM public.client_coupons x WHERE x.id = $1' INTO v USING p_id;
    IF v IS NOT NULL THEN RETURN jsonb_build_object('type', 'coupon', 'data', v); END IF;
  END IF;

  IF to_regclass('public.referral_rewards') IS NOT NULL THEN
    EXECUTE $q$
      SELECT to_jsonb(r) || jsonb_build_object('referral_leads',
        (SELECT jsonb_build_object('lead_name', l.lead_name, 'lead_email', l.lead_email, 'lead_phone', l.lead_phone)
         FROM public.referral_leads l WHERE l.id = r.referral_lead_id))
      FROM public.referral_rewards r WHERE r.id = $1
    $q$ INTO v USING p_id;
    IF v IS NOT NULL THEN RETURN jsonb_build_object('type', 'reward', 'data', v); END IF;
  END IF;

  IF to_regclass('public.affiliate_rewards') IS NOT NULL THEN
    EXECUTE $q$
      SELECT to_jsonb(r) || jsonb_build_object('affiliate_leads',
        (SELECT jsonb_build_object('lead_name', l.lead_name, 'lead_email', l.lead_email, 'lead_phone', l.lead_phone)
         FROM public.affiliate_leads l WHERE l.id = r.affiliate_lead_id))
      FROM public.affiliate_rewards r WHERE r.id = $1
    $q$ INTO v USING p_id;
    IF v IS NOT NULL THEN RETURN jsonb_build_object('type', 'affiliate_reward', 'data', v); END IF;
  END IF;

  IF to_regclass('public.referral_leads') IS NOT NULL THEN
    EXECUTE 'SELECT to_jsonb(x) FROM public.referral_leads x WHERE x.id = $1' INTO v USING p_id;
    IF v IS NOT NULL THEN
      EXECUTE 'SELECT to_jsonb(r) FROM public.referral_rewards r WHERE r.referral_lead_id = $1 LIMIT 1' INTO v_reward USING p_id;
      RETURN jsonb_build_object('type', 'lead', 'data', v || jsonb_build_object(
        'reward', v_reward,
        'amount', COALESCE((v_reward ->> 'amount')::numeric, 0),
        'status', COALESCE(v_reward ->> 'status', 'pending')
      ));
    END IF;
  END IF;

  IF to_regclass('public.affiliate_leads') IS NOT NULL THEN
    EXECUTE 'SELECT to_jsonb(x) FROM public.affiliate_leads x WHERE x.id = $1' INTO v USING p_id;
    IF v IS NOT NULL THEN
      EXECUTE 'SELECT to_jsonb(r) FROM public.affiliate_rewards r WHERE r.affiliate_lead_id = $1 LIMIT 1' INTO v_reward USING p_id;
      RETURN jsonb_build_object('type', 'affiliate_lead', 'data', v || jsonb_build_object(
        'reward', v_reward,
        'amount', COALESCE((v_reward ->> 'amount')::numeric, 0),
        'status', COALESCE(v_reward ->> 'status', 'pending')
      ));
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

-- Checkout de assinatura (/pagar/:token, /p/:id, /pagar-assinatura/:id)
-- Ordem de busca: token do link do ciclo → UUID da assinatura → primeiro nome (legado).
-- No fallback por nome, os dados pessoais do cliente NÃO são devolvidos.
CREATE OR REPLACE FUNCTION public.public_get_subscription_checkout(p_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_link     public.subscription_payment_links%ROWTYPE;
  v_sub      public.subscriptions%ROWTYPE;
  v_client   public.clients%ROWTYPE;
  v_next     public.subscription_payment_links%ROWTYPE;
  v_redact   boolean := false;
  v_client_j jsonb;
BEGIN
  IF p_id IS NULL OR btrim(p_id) = '' THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_link FROM public.subscription_payment_links WHERE token = p_id LIMIT 1;

  IF FOUND THEN
    SELECT * INTO v_sub FROM public.subscriptions WHERE id = v_link.subscription_id;
  ELSIF p_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT * INTO v_sub FROM public.subscriptions WHERE id = p_id::uuid;
  ELSE
    SELECT s.* INTO v_sub
    FROM public.subscriptions s
    JOIN public.clients c ON c.id = s.client_id
    WHERE s.status = 'active'
      AND c.name ILIKE (replace(replace(p_id, '%', ''), '_', '') || '%')
    ORDER BY s.created_at DESC
    LIMIT 1;
    v_redact := true;
  END IF;

  IF v_sub.id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_client FROM public.clients WHERE id = v_sub.client_id;

  -- Acesso legado (sem token): garante um link pendente do ciclo atual no servidor
  IF v_link.id IS NULL THEN
    SELECT * INTO v_link
    FROM public.subscription_payment_links
    WHERE subscription_id = v_sub.id AND status = 'pending'
    ORDER BY created_at DESC
    LIMIT 1;

    IF NOT FOUND AND v_sub.status = 'active' THEN
      INSERT INTO public.subscription_payment_links (subscription_id, client_id, amount, due_date, status)
      VALUES (v_sub.id, v_sub.client_id, v_sub.value, v_sub.next_payment, 'pending')
      RETURNING * INTO v_link;
    END IF;
  END IF;

  IF v_link.id IS NOT NULL AND v_link.status = 'paid' THEN
    SELECT * INTO v_next
    FROM public.subscription_payment_links
    WHERE subscription_id = v_sub.id AND status = 'pending'
    ORDER BY created_at DESC
    LIMIT 1;
  END IF;

  v_client_j := jsonb_build_object(
    'id', v_client.id,
    'name', CASE WHEN v_redact THEN split_part(COALESCE(v_client.name, ''), ' ', 1) ELSE v_client.name END,
    'email', CASE WHEN v_redact THEN NULL ELSE v_client.email END,
    'document', CASE WHEN v_redact THEN NULL ELSE v_client.document END,
    'phone', CASE WHEN v_redact THEN NULL ELSE v_client.phone END
  );

  RETURN jsonb_build_object(
    'link', CASE WHEN v_link.id IS NULL THEN NULL ELSE to_jsonb(v_link) END,
    'subscription', jsonb_build_object(
      'id', v_sub.id,
      'plan_name', v_sub.plan_name,
      'value', v_sub.value,
      'status', v_sub.status,
      'next_payment', v_sub.next_payment,
      'clients', v_client_j
    ),
    'next_cycle_link', CASE WHEN v_next.id IS NULL THEN NULL ELSE to_jsonb(v_next) END
  );
END;
$$;


-- ─── 5. RPCs DE PAGAMENTO CHAMADAS PELO NAVEGADOR ───────────────────────────

-- 5a. finalize_card_payment_attempt: agora exige que quem chama possa agir pelo
--     cliente, só permite REDUZIR o valor (bruto → líquido) e só vincula a uma
--     cobrança pai do mesmo cliente.
CREATE OR REPLACE FUNCTION public.finalize_card_payment_attempt(
  p_transaction_id    text,
  p_client_id         uuid,
  p_base_amount       numeric,
  p_gross_amount      numeric DEFAULT NULL,
  p_installments      integer DEFAULT 1,
  p_parent_payment_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_child      public.payments%ROWTYPE;
  v_base_amt   numeric := ROUND(GREATEST(COALESCE(p_base_amount, 0), 0)::numeric, 2);
  v_gross_amt  numeric := ROUND(GREATEST(COALESCE(p_gross_amount, p_base_amount, 0), 0)::numeric, 2);
  v_note       text;
  v_new_desc   text;
BEGIN
  IF NOT COALESCE(public.can_act_for_client(p_client_id), false) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_child
  FROM public.payments
  WHERE transaction_id = btrim(p_transaction_id)
    AND client_id = p_client_id
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'payment_not_found');
  END IF;

  -- Valor nunca pode subir nem ficar zerado
  IF v_base_amt <= 0 OR v_base_amt > COALESCE(v_child.amount, 0) THEN
    v_base_amt := v_child.amount;
  END IF;

  IF p_parent_payment_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.payments WHERE id = p_parent_payment_id AND client_id = p_client_id
  ) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'parent_not_found');
  END IF;

  v_note := CASE
    WHEN v_gross_amt > v_base_amt + 0.01 THEN
      'Cartão ' || COALESCE(GREATEST(p_installments, 1), 1)::text || 'x (c/ taxa MP R$ ' ||
      REPLACE(TO_CHAR(v_gross_amt, 'FM9999990.00'), '.', ',') || ')'
    ELSE
      'Cartão ' || COALESCE(GREATEST(p_installments, 1), 1)::text || 'x'
  END;

  v_new_desc := CASE
    WHEN COALESCE(v_child.description, '') ILIKE '%Cartão%x%' THEN v_child.description
    WHEN NULLIF(btrim(v_child.description), '') IS NOT NULL THEN v_child.description || ' · ' || v_note
    ELSE v_note
  END;

  IF p_parent_payment_id IS NOT NULL AND p_parent_payment_id <> v_child.id THEN
    UPDATE public.payments
    SET parent_payment_id = p_parent_payment_id,
        amount = v_base_amt,
        description = v_new_desc,
        is_partial_attempt = (v_child.status <> 'paid')
    WHERE id = v_child.id
    RETURNING * INTO v_child;
  ELSE
    UPDATE public.payments
    SET amount = v_base_amt,
        description = v_new_desc
    WHERE id = v_child.id
    RETURNING * INTO v_child;
  END IF;

  UPDATE public.invoices
  SET amount = v_base_amt,
      description = v_new_desc
  WHERE payment_id = v_child.id;

  RETURN jsonb_build_object(
    'ok', true,
    'payment_id', v_child.id,
    'amount', v_child.amount,
    'parent_payment_id', v_child.parent_payment_id,
    'partial_applied', v_child.partial_applied
  );
END;
$$;

-- 5b. confirm_partial_payment_by_tx: NÃO marca mais como pago.
--     A baixa só acontece pelo webhook ou pelo check-status do gateway,
--     que consultam o Mercado Pago / EFI / Mistic de verdade.
CREATE OR REPLACE FUNCTION public.confirm_partial_payment_by_tx(
  p_transaction_id text,
  p_client_id      uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_child public.payments%ROWTYPE;
BEGIN
  IF NOT COALESCE(public.can_act_for_client(p_client_id), false) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_child
  FROM public.payments
  WHERE transaction_id = btrim(p_transaction_id)
    AND client_id = p_client_id
  ORDER BY created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('confirmed', false, 'reason', 'not_found');
  END IF;

  RETURN jsonb_build_object(
    'confirmed', v_child.status = 'paid',
    'status', v_child.status,
    'payment_id', v_child.id,
    'parent_payment_id', v_child.parent_payment_id,
    'partial_applied', v_child.partial_applied
  );
END;
$$;


-- ─── 6. GUARDAS INJETADAS NAS FUNÇÕES EXISTENTES ────────────────────────────
-- Em vez de reescrever as funções (e arriscar divergir do que está em produção),
-- lemos a definição atual do banco e inserimos uma verificação logo após o BEGIN.

DO $$
DECLARE
  r       record;
  v_def   text;
  v_guard text;
  v_admin_guard text := E'\nBEGIN\n  -- pcon_security_guard\n  IF NOT (COALESCE(public.is_admin(), false) OR COALESCE(auth.role(), '''') = ''service_role'' OR session_user NOT IN (''authenticator'', ''anon'', ''authenticated'')) THEN\n    RAISE EXCEPTION ''Acesso negado'' USING ERRCODE = ''42501'';\n  END IF;\n';
  v_client_guard text := E'\nBEGIN\n  -- pcon_security_guard\n  IF NOT COALESCE(public.can_act_for_client(p_client_id), false) THEN\n    RAISE EXCEPTION ''Acesso negado'' USING ERRCODE = ''42501'';\n  END IF;\n';
  v_link_guard text := E'\nBEGIN\n  -- pcon_security_guard\n  IF NOT (COALESCE(public.is_admin(), false) OR COALESCE(auth.role(), '''') = ''service_role'') THEN\n    IF NOT EXISTS (\n      SELECT 1\n      FROM public.payments pg_pay\n      JOIN public.payment_links pg_link ON pg_link.token = p_token\n      WHERE pg_pay.status = ''paid''\n        AND (pg_pay.id = p_payment_id OR (NULLIF(btrim(p_transaction_id), '''') IS NOT NULL AND pg_pay.transaction_id = btrim(p_transaction_id)))\n        AND (pg_pay.payment_link_id = pg_link.id OR pg_pay.client_id = pg_link.client_id)\n    ) THEN\n      RETURN jsonb_build_object(''completed'', false, ''reason'', ''payment_not_confirmed'');\n    END IF;\n  END IF;\n';
BEGIN
  FOR r IN
    SELECT p.oid, p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    JOIN pg_language l ON l.oid = p.prolang
    WHERE n.nspname = 'public'
      AND l.lanname = 'plpgsql'
      AND p.proname IN (
        -- só admin / service_role / cron
        'advance_subscription_cycle', 'apply_partial_payment', 'register_manual_payment',
        'configure_payment_link_billing', 'create_payment_link_for_open_payment',
        'send_test_admin_push', 'get_push_http_status',
        -- cliente do portal (precisa ser o dono)
        'link_partial_payment_attempt',
        -- link avulso (só conclui se o pagamento já estiver pago de verdade)
        'complete_payment_link'
      )
  LOOP
    v_def := pg_get_functiondef(r.oid);
    CONTINUE WHEN position('pcon_security_guard' IN v_def) > 0;

    v_guard := CASE r.proname
      WHEN 'link_partial_payment_attempt' THEN v_client_guard
      WHEN 'complete_payment_link' THEN v_link_guard
      ELSE v_admin_guard
    END;

    IF v_def !~ E'\\nBEGIN[ \\t]*\\n' THEN
      RAISE WARNING '[security] Não foi possível proteger %: BEGIN não encontrado', r.proname;
      CONTINUE;
    END IF;

    -- Substitui apenas a primeira ocorrência (sem flag g)
    v_def := regexp_replace(v_def, E'\\nBEGIN[ \\t]*\\n', v_guard);
    EXECUTE v_def;
    RAISE NOTICE '[security] Guarda aplicada em %', r.proname;
  END LOOP;
END $$;


-- ─── 7. PERMISSÕES DE EXECUÇÃO ──────────────────────────────────────────────
-- Por padrão o Postgres deixa QUALQUER um executar funções. Revogamos de todas
-- as funções do schema public e liberamos só o necessário.

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.prorettype <> 'trigger'::regtype
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e') -- ignora funções de extensões
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', r.sig);
  END LOOP;
END $$;

-- Funções usadas dentro das políticas RLS precisam ser executáveis pelo anon
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_header(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.current_portal_client_id() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_act_for_client(uuid) TO anon, authenticated;

-- RPCs públicas (todas validam token/escopo internamente)
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'get_public_payment_gateway_status',
        'public_get_payment_link',
        'public_get_contract',
        'public_get_receipt',
        'public_get_subscription_checkout',
        'prepare_payment_link_payer',
        'complete_payment_link',
        'finalize_card_payment_attempt',
        'link_partial_payment_attempt',
        'confirm_partial_payment_by_tx'
      )
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon, authenticated', r.sig);
  END LOOP;
END $$;

-- Funções novas criadas no futuro também nascem fechadas para o anon
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon;


-- ─── 8. RATE LIMIT ──────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.security_rate_limits (
  key          text PRIMARY KEY,
  hits         integer NOT NULL DEFAULT 0,
  window_start timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.security_rate_limits ENABLE ROW LEVEL SECURITY;
-- sem políticas: só service_role acessa

CREATE OR REPLACE FUNCTION public.security_hit_rate_limit(p_key text, p_max integer, p_window_seconds integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hits integer;
BEGIN
  INSERT INTO public.security_rate_limits AS r (key, hits, window_start)
  VALUES (p_key, 1, now())
  ON CONFLICT (key) DO UPDATE
    SET hits = CASE WHEN r.window_start < now() - make_interval(secs => p_window_seconds) THEN 1 ELSE r.hits + 1 END,
        window_start = CASE WHEN r.window_start < now() - make_interval(secs => p_window_seconds) THEN now() ELSE r.window_start END
  RETURNING hits INTO v_hits;

  -- limpeza ocasional
  IF random() < 0.01 THEN
    DELETE FROM public.security_rate_limits WHERE window_start < now() - interval '1 day';
  END IF;

  RETURN v_hits > p_max;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.security_hit_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.security_hit_rate_limit(text, integer, integer) TO service_role;


-- ─── 9. SEGREDO INTERNO + CRONS ─────────────────────────────────────────────

DO $$
BEGIN
  IF to_regclass('vault.secrets') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'INTERNAL_FUNCTION_SECRET') THEN
    PERFORM vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'INTERNAL_FUNCTION_SECRET',
      'Segredo para chamadas internas (cron/Vercel) às Edge Functions'
    );
  END IF;
END $$;

-- Faz os crons enviarem o header x-internal-secret
DO $$
DECLARE
  v_oid oid;
  v_def text;
BEGIN
  SELECT p.oid INTO v_oid
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'fn_sync_configured_reminder_crons'
  LIMIT 1;

  IF v_oid IS NULL THEN
    RETURN;
  END IF;

  v_def := pg_get_functiondef(v_oid);
  IF position('x-internal-secret' IN v_def) = 0 THEN
    v_def := replace(
      v_def,
      $r$headers := '{"Content-Type":"application/json"}'::jsonb$r$,
      $r$headers := jsonb_build_object('Content-Type', 'application/json', 'x-internal-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'INTERNAL_FUNCTION_SECRET' LIMIT 1))$r$
    );
    EXECUTE v_def;
  END IF;

  PERFORM public.fn_sync_configured_reminder_crons();
END $$;
