-- Aba "Meus Lembretes": bloco de notas/agenda do admin com aviso opcional por push.
CREATE TABLE IF NOT EXISTS public.admin_reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  notes TEXT,
  remind_at TIMESTAMPTZ,                      -- data/hora do compromisso (opcional)
  notify BOOLEAN NOT NULL DEFAULT false,      -- true = enviar notificação push
  notified_at TIMESTAMPTZ,                    -- preenchido quando o aviso já foi enviado
  done BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_reminders_due
  ON public.admin_reminders (remind_at)
  WHERE notify = true AND notified_at IS NULL AND done = false;

ALTER TABLE public.admin_reminders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "admin_full_access" ON public.admin_reminders;
CREATE POLICY "admin_full_access" ON public.admin_reminders
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Ao editar data/aviso, o lembrete volta a ficar "pendente de aviso".
CREATE OR REPLACE FUNCTION public.fn_reset_reminder_notified()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.remind_at IS DISTINCT FROM OLD.remind_at OR NEW.notify IS DISTINCT FROM OLD.notify THEN
    NEW.notified_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_reset_reminder_notified ON public.admin_reminders;
CREATE TRIGGER trg_reset_reminder_notified
  BEFORE UPDATE ON public.admin_reminders
  FOR EACH ROW EXECUTE FUNCTION public.fn_reset_reminder_notified();

-- Envia os avisos vencidos: cria a notificação do admin (o webhook existente dispara o push).
CREATE OR REPLACE FUNCTION public.fn_send_due_admin_reminders()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT * FROM public.admin_reminders
    WHERE notify = true AND done = false AND notified_at IS NULL
      AND remind_at IS NOT NULL AND remind_at <= now()
    FOR UPDATE SKIP LOCKED
  LOOP
    INSERT INTO public.admin_notifications (title, message, category, type, metadata)
    VALUES (
      'Lembrete: ' || r.title,
      COALESCE(NULLIF(r.notes, ''), r.title) || ' — ' ||
        to_char(r.remind_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY "às" HH24:MI'),
      'general', 'reminder', jsonb_build_object('reminder_id', r.id)
    );
    UPDATE public.admin_reminders SET notified_at = now() WHERE id = r.id;
  END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.fn_send_due_admin_reminders() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  BEGIN PERFORM cron.unschedule('admin-reminders-push'); EXCEPTION WHEN OTHERS THEN NULL; END;
  PERFORM cron.schedule('admin-reminders-push', '* * * * *', 'SELECT public.fn_send_due_admin_reminders();');
END $$;
