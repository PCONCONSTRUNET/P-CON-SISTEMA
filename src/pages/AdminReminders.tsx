import { useState } from 'react';
import { Plus, Pencil, Trash2, Bell, BellOff, CheckCircle2, Circle } from 'lucide-react';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import DashboardLayout from '@/components/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useAdminReminders, type AdminReminder } from '@/hooks/useAdminReminders';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

// <input type="datetime-local"> usa horário local, sem fuso.
const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const emptyForm = { title: '', notes: '', remind_at: '', notify: false };

const AdminReminders = () => {
  const { reminders, loading, addReminder, updateReminder, deleteReminder, toggleDone } = useAdminReminders();
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [tab, setTab] = useState<'pending' | 'done' | 'all'>('pending');

  const openNew = () => {
    setEditingId(null);
    setForm(emptyForm);
    setOpen(true);
  };

  const openEdit = (r: AdminReminder) => {
    setEditingId(r.id);
    setForm({ title: r.title, notes: r.notes || '', remind_at: toLocalInput(r.remind_at), notify: r.notify });
    setOpen(true);
  };

  const save = async () => {
    if (!form.title.trim()) return toast.error('Informe um título');
    if (form.notify && !form.remind_at) return toast.error('Defina data e hora para receber a notificação');
    const payload = {
      title: form.title.trim(),
      notes: form.notes.trim() || null,
      remind_at: form.remind_at ? new Date(form.remind_at).toISOString() : null,
      notify: form.notify,
    };
    const ok = editingId ? await updateReminder(editingId, payload) : await addReminder(payload);
    if (ok) setOpen(false);
  };

  const list = reminders.filter((r) => (tab === 'all' ? true : tab === 'done' ? r.done : !r.done));

  return (
    <DashboardLayout title="Meus Lembretes" subtitle="Anotações, reuniões e avisos">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
            <TabsList>
              <TabsTrigger value="pending">Pendentes</TabsTrigger>
              <TabsTrigger value="done">Concluídos</TabsTrigger>
              <TabsTrigger value="all">Todos</TabsTrigger>
            </TabsList>
          </Tabs>
          <Button onClick={openNew}><Plus className="w-4 h-4 mr-1" /> Novo lembrete</Button>
        </div>

        {loading ? (
          <p className="text-sm text-muted-foreground">Carregando...</p>
        ) : list.length === 0 ? (
          <div className="glass-card p-8 text-center text-sm text-muted-foreground">Nenhum lembrete por aqui.</div>
        ) : (
          <div className="space-y-3">
            {list.map((r) => {
              const overdue = !r.done && r.remind_at && new Date(r.remind_at) < new Date();
              return (
                <div key={r.id} className={cn('glass-card p-4 flex items-start gap-3', r.done && 'opacity-60')}>
                  <button onClick={() => toggleDone(r)} className="mt-0.5" aria-label="Concluir">
                    {r.done ? <CheckCircle2 className="w-5 h-5 text-emerald-400" /> : <Circle className="w-5 h-5 text-muted-foreground" />}
                  </button>
                  <div className="flex-1 min-w-0">
                    <p className={cn('font-semibold text-sm', r.done && 'line-through')}>{r.title}</p>
                    {r.notes && <p className="text-xs text-muted-foreground mt-1 whitespace-pre-wrap">{r.notes}</p>}
                    <div className="flex items-center gap-2 mt-2 flex-wrap">
                      {r.remind_at && (
                        <Badge variant="outline" className={cn(overdue && 'border-red-500/50 text-red-400')}>
                          {format(new Date(r.remind_at), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}
                        </Badge>
                      )}
                      {r.notify ? (
                        <Badge variant="outline" className="gap-1 text-blue-400 border-blue-500/40">
                          <Bell className="w-3 h-3" /> {r.notified_at ? 'Aviso enviado' : 'Avisar'}
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="gap-1 text-muted-foreground"><BellOff className="w-3 h-3" /> Sem aviso</Badge>
                      )}
                    </div>
                  </div>
                  <Button size="icon" variant="ghost" onClick={() => openEdit(r)}><Pencil className="w-4 h-4" /></Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => confirm('Excluir este lembrete?') && deleteReminder(r.id)}
                  >
                    <Trash2 className="w-4 h-4 text-red-400" />
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editingId ? 'Editar lembrete' : 'Novo lembrete'}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Título</Label>
              <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Ex.: Reunião com cliente" />
            </div>
            <div className="space-y-1.5">
              <Label>Anotações</Label>
              <Textarea rows={4} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>Data e hora</Label>
              <Input type="datetime-local" value={form.remind_at} onChange={(e) => setForm({ ...form, remind_at: e.target.value })} />
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border/40 p-3">
              <div>
                <p className="text-sm font-medium">Me avisar com notificação</p>
                <p className="text-xs text-muted-foreground">Se desligado, fica só salvo na lista.</p>
              </div>
              <Switch checked={form.notify} onCheckedChange={(v) => setForm({ ...form, notify: v })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button onClick={save}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
};

export default AdminReminders;
