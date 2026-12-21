import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

export interface AdminReminder {
  id: string;
  title: string;
  notes: string | null;
  remind_at: string | null;
  notify: boolean;
  notified_at: string | null;
  done: boolean;
  created_at: string;
}

export type AdminReminderInput = Pick<AdminReminder, 'title' | 'notes' | 'remind_at' | 'notify'>;

// Tabela nova: ainda não está nos tipos gerados do Supabase.
const table = () => (supabase as any).from('admin_reminders');

export const useAdminReminders = () => {
  const [reminders, setReminders] = useState<AdminReminder[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchReminders = useCallback(async () => {
    const { data, error } = await table().select('*').order('remind_at', { ascending: true, nullsFirst: false });
    if (error) {
      console.error(error);
      toast.error('Erro ao carregar lembretes');
    } else {
      setReminders((data as AdminReminder[]) || []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchReminders();
  }, [fetchReminders]);

  const run = async (op: PromiseLike<{ error: any }>, okMsg: string, errMsg: string) => {
    const { error } = await op;
    if (error) {
      console.error(error);
      toast.error(errMsg);
      return false;
    }
    toast.success(okMsg);
    await fetchReminders();
    return true;
  };

  return {
    reminders,
    loading,
    addReminder: (i: AdminReminderInput) => run(table().insert([i]), 'Lembrete criado!', 'Erro ao criar lembrete'),
    updateReminder: (id: string, i: Partial<AdminReminder>) =>
      run(table().update(i).eq('id', id), 'Lembrete atualizado!', 'Erro ao atualizar lembrete'),
    deleteReminder: (id: string) => run(table().delete().eq('id', id), 'Lembrete excluído!', 'Erro ao excluir lembrete'),
    toggleDone: (r: AdminReminder) =>
      run(table().update({ done: !r.done }).eq('id', r.id), r.done ? 'Reaberto' : 'Concluído!', 'Erro ao atualizar'),
  };
};
