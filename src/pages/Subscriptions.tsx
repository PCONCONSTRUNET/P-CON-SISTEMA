import { useMemo, useState } from 'react';
import { Search, Filter, MoreHorizontal, Trash2, Calendar, AlertTriangle, Plus, Pencil, CreditCard, Loader2, Receipt, QrCode, FileText, CheckCircle, Link, X } from 'lucide-react';
import DashboardLayout from '@/components/DashboardLayout';
import WhatsAppSendModal, { WhatsAppSendParams } from '@/components/WhatsAppSendModal';

// WhatsApp Icon Component
const WhatsAppIcon = ({ className }: { className?: string }) => (
  <svg 
    viewBox="0 0 24 24" 
    className={className}
    fill="currentColor"
  >
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
  </svg>
);
import DataTable from '@/components/DataTable';
import StatusBadge from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { useGlobalData, Subscription } from '@/contexts/GlobalDataContext';
import ClientSearchSelect from '@/components/ClientSearchSelect';

import { supabase } from '@/integrations/supabase/client';
import { differenceInCalendarDays, isPast, isToday, format, addDays } from 'date-fns';
import { formatBrazilDate, formatDateForInput, inputDateToISO, normalizeInputDate, parseDate, toBrazilTime } from '@/utils/dateUtils';
import { toast } from 'sonner';
import { useWhatsAppReminder } from '@/hooks/useWhatsAppReminder';
import { useSubscriptionReminder } from '@/hooks/useSubscriptionReminder';
import {
  advanceSubscriptionCycleClient,
  buildSubscriptionPaymentUrl,
  ensureSubscriptionPaymentLink,
} from '@/utils/subscriptionLinks';

const PUBLIC_APP_URL = 'https://www.pconassinantes.site';

const Subscriptions = () => {
  const [search, setSearch] = useState('');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [isDetailsDialogOpen, setIsDetailsDialogOpen] = useState(false);
  const [selectedSubscription, setSelectedSubscription] = useState<Subscription | null>(null);
  const [editingSubscription, setEditingSubscription] = useState<Subscription | null>(null);
  const [generatingChargeId, setGeneratingChargeId] = useState<string | null>(null);
  const [markingPaidId, setMarkingPaidId] = useState<string | null>(null);
  const [newSubscription, setNewSubscription] = useState({
    clientId: '',
    planName: '',
    value: '',
    dueDate: '',
  });
  const [newCharge, setNewCharge] = useState({
    clientId: '',
    value: '',
    description: '',
    dueDate: '',
    billingType: 'PIX' as 'PIX' | 'CREDIT_CARD',
  });
  const [isCreatingCharge, setIsCreatingCharge] = useState(false);
  const [newManualPayment, setNewManualPayment] = useState({
    clientId: '',
    value: '',
    description: '',
    paidAt: formatDateForInput(new Date().toISOString()),
    paymentMethod: 'PIX' as 'PIX' | 'DINHEIRO' | 'TRANSFERENCIA' | 'OUTRO',
  });
  const [isRegisteringPayment, setIsRegisteringPayment] = useState(false);
  const [whatsappModalOpen, setWhatsappModalOpen] = useState(false);
  const [whatsappParams, setWhatsappParams] = useState<WhatsAppSendParams | null>(null);

  const { subscriptions, clients, loadingSubscriptions: loading, addSubscription, updateSubscription, deleteSubscription, refetchSubscriptions, refetchPayments, refetchInvoices } = useGlobalData();

  const { sendReminder, sendingReminderId } = useWhatsAppReminder();
  const { sendReminderIfNeeded } = useSubscriptionReminder();

  const [dateFilterPreset, setDateFilterPreset] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const todayYmd = formatBrazilDate(new Date(), 'yyyy-MM-dd');
  const next7Ymd = formatBrazilDate(addDays(new Date(), 7), 'yyyy-MM-dd');
  const thisMonthYm = todayYmd.slice(0, 7);
  const nextMonthDate = new Date();
  nextMonthDate.setMonth(nextMonthDate.getMonth() + 1);
  const nextMonthYm = formatBrazilDate(nextMonthDate, 'yyyy-MM');

  const normalizeText = (value?: string | null) =>
    (value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{Mn}/gu, '')
      .trim();

  const getDueYmd = (value?: string | null) => {
    if (!value || Number.isNaN(parseDate(value).getTime())) return '';
    const ymd = formatBrazilDate(value, 'yyyy-MM-dd');
    return /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? ymd : '';
  };

  const statusFilterLabels: Record<string, string> = {
    active: 'Ativas',
    pending: 'Pendentes',
    cancelled: 'Canceladas',
    inactive: 'Inativas',
  };

  const subscriptionStatusOptions = useMemo(
    () => Array.from(new Set(subscriptions.map((s) => s.status).filter(Boolean))),
    [subscriptions],
  );

  const dueDayOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const sub of subscriptions) {
      const ymd = getDueYmd(sub.next_payment);
      if (!ymd) continue;
      const day = ymd.slice(8, 10);
      counts.set(day, (counts.get(day) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([day, count]) => ({ day, count }))
      .sort((a, b) => Number(a.day) - Number(b.day));
  }, [subscriptions]);

  const filteredSubscriptions = subscriptions
    .filter(sub => {
      const term = normalizeText(search);
      const termDigits = term.replace(/\D/g, '');
      const matchesSearch =
        !term ||
        [
          sub.clients?.name,
          sub.plan_name,
          sub.clients?.email,
          sub.clients?.phone,
          sub.clients?.document,
        ].some((field) => normalizeText(field).includes(term)) ||
        (termDigits.length >= 3 &&
          [sub.clients?.phone, sub.clients?.document].some((field) =>
            (field || '').replace(/\D/g, '').includes(termDigits),
          ));
      if (!matchesSearch) return false;

      if (statusFilter !== 'all' && sub.status !== statusFilter) return false;

      if (dateFilterPreset !== 'all') {
        const dueYmd = getDueYmd(sub.next_payment);
        if (!dueYmd) return false;

        if (dateFilterPreset.startsWith('day:')) {
          const targetDay = dateFilterPreset.slice(4);
          if (dueYmd.slice(8, 10) !== targetDay) return false;
        } else {
          if (dateFilterPreset === 'overdue' && !(dueYmd < todayYmd)) return false;
          if (dateFilterPreset === 'today' && dueYmd !== todayYmd) return false;
          if (dateFilterPreset === 'next7' && !(dueYmd >= todayYmd && dueYmd <= next7Ymd)) return false;
          if (dateFilterPreset === 'this_month' && !dueYmd.startsWith(thisMonthYm)) return false;
          if (dateFilterPreset === 'next_month' && !dueYmd.startsWith(nextMonthYm)) return false;
          if (dateFilterPreset === 'custom') {
            if (dateFrom && dueYmd < dateFrom) return false;
            if (dateTo && dueYmd > dateTo) return false;
          }
        }
      }

      return true;
    })
    .sort((a, b) => {
      const dateA = getDueYmd(a.next_payment) || '9999-12-31';
      const dateB = getDueYmd(b.next_payment) || '9999-12-31';
      if (dateA !== dateB) return dateA.localeCompare(dateB);
      return normalizeText(a.clients?.name).localeCompare(normalizeText(b.clients?.name));
    });

  const activeFiltersCount =
    (search.trim() ? 1 : 0) +
    (dateFilterPreset !== 'all' ? 1 : 0) +
    (statusFilter !== 'all' ? 1 : 0);

  const clearAllFilters = () => {
    setSearch('');
    setDateFilterPreset('all');
    setDateFrom('');
    setDateTo('');
    setStatusFilter('all');
  };

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    }).format(value);
  };

  const revenueSource =
    statusFilter === 'all'
      ? filteredSubscriptions.filter((s) => s.status === 'active')
      : filteredSubscriptions;
  const displayedRevenue = revenueSource.reduce((acc, s) => acc + Number(s.value), 0);
  const revenueLabel = dateFilterPreset.startsWith('day:')
    ? `Receita (Dia ${dateFilterPreset.slice(4)})`
    : activeFiltersCount > 0
      ? 'Receita Filtrada'
      : 'Receita/Mês';

  const handleAddSubscription = async () => {
    if (!newSubscription.clientId || !newSubscription.planName || !newSubscription.value || !newSubscription.dueDate) {
      toast.error('Por favor, preencha todos os campos.');
      return;
    }

    try {
      // Save locally without ASAAS
      const result = await addSubscription({
        client_id: newSubscription.clientId,
        plan_name: newSubscription.planName,
        value: parseFloat(newSubscription.value),
        next_payment: inputDateToISO(newSubscription.dueDate),
        status: 'active',
      });

      if (result) {
        toast.success('Assinatura criada com sucesso!');
        setNewSubscription({ clientId: '', planName: '', value: '', dueDate: '' });
        setIsDialogOpen(false);
      }
    } catch (error: any) {
      console.error('Error creating subscription:', error);
      toast.error(error.message || 'Erro ao criar assinatura');
    }
  };

  const handleCreateSingleCharge = async () => {
    if (!newCharge.clientId || !newCharge.value || !newCharge.dueDate) {
      toast.error('Preencha todos os campos obrigatórios');
      return;
    }

    const selectedClient = clients.find(c => c.id === newCharge.clientId);
    if (!selectedClient) {
      toast.error('Cliente não encontrado');
      return;
    }

    setIsCreatingCharge(true);
    try {
      // Salvar cobrança diretamente no banco como pendente
      const { error: dbError } = await supabase
        .from('payments')
        .insert({
          client_id: selectedClient.id,
          subscription_id: null,
          amount: parseFloat(newCharge.value),
          status: 'pending',
          payment_method: newCharge.billingType === 'PIX' ? 'PIX' : 'CREDIT_CARD',
          description: newCharge.description || `Cobrança para ${selectedClient.name}`,
          due_date: new Date(newCharge.dueDate + 'T12:00:00').toISOString(),
        });

      if (dbError) {
        console.error('Error creating charge:', dbError);
        toast.error('Erro ao criar cobrança: ' + dbError.message);
        return;
      }

      toast.success('Cobrança criada com sucesso!');
      setIsDialogOpen(false);
      setNewCharge({ clientId: '', value: '', description: '', dueDate: '', billingType: 'PIX' });
    } catch (error: any) {
      console.error('Error in handleCreateSingleCharge:', error);
      toast.error('Erro ao criar cobrança');
    } finally {
      setIsCreatingCharge(false);
    }
  };

  const handleRegisterManualPayment = async () => {
    if (!newManualPayment.clientId || !newManualPayment.value || !newManualPayment.paidAt) {
      toast.error('Preencha todos os campos obrigatórios');
      return;
    }

    const selectedClient = clients.find(c => c.id === newManualPayment.clientId);
    if (!selectedClient) {
      toast.error('Cliente não encontrado');
      return;
    }

    const amountValue = parseFloat(newManualPayment.value);
    if (!Number.isFinite(amountValue) || amountValue <= 0) {
      toast.error('Informe um valor válido');
      return;
    }

    const paidAtIso = new Date(newManualPayment.paidAt + 'T12:00:00').toISOString();
    const description = newManualPayment.description || `Pagamento manual de ${selectedClient.name}`;

    setIsRegisteringPayment(true);
    try {
      // Caminho rápido: 1 única RPC atômica (insere pagamento + fatura na mesma transação)
      const { error: rpcError } = await (supabase as any).rpc('register_manual_payment', {
        p_client_id: selectedClient.id,
        p_amount: amountValue,
        p_payment_method: newManualPayment.paymentMethod,
        p_description: description,
        p_paid_at: paidAtIso,
      });

      if (rpcError) {
        const isMissingRpc =
          rpcError.code === 'PGRST202' ||
          String(rpcError.message || '').includes('register_manual_payment');
        if (!isMissingRpc) throw rpcError;

        // Fallback caso a migration SQL ainda não tenha sido aplicada
        const { data: payment, error: pError } = await supabase
          .from('payments')
          .insert({
            client_id: selectedClient.id,
            amount: amountValue,
            status: 'paid',
            payment_method: newManualPayment.paymentMethod,
            description,
            paid_at: paidAtIso,
          })
          .select('id, amount, description')
          .single();

        if (pError) throw pError;

        const year = new Date().getFullYear();
        const month = String(new Date().getMonth() + 1).padStart(2, '0');
        const invoiceNumber = `MANUAL-${year}${month}-${payment.id.slice(-4).toUpperCase()}`;

        const { error: invError } = await supabase
          .from('invoices')
          .insert({
            payment_id: payment.id,
            client_id: selectedClient.id,
            number: invoiceNumber,
            amount: payment.amount,
            status: 'issued',
            description: payment.description,
          });

        if (invError) throw invError;
      }

      void refetchPayments();
      void refetchInvoices();
      toast.success('Pagamento registrado com sucesso!');
      setIsDialogOpen(false);
      setNewManualPayment({
        clientId: '',
        value: '',
        description: '',
        paidAt: formatDateForInput(new Date().toISOString()),
        paymentMethod: 'PIX',
      });
    } catch (error: any) {
      console.error('Error registering manual payment:', error);
      toast.error('Erro ao registrar pagamento: ' + (error.message || 'Erro desconhecido'));
    } finally {
      setIsRegisteringPayment(false);
    }
  };

  const openEditDialog = (subscription: Subscription) => {
    setEditingSubscription(subscription);
    setIsEditDialogOpen(true);
  };

  const handleUpdateSubscription = async () => {
    if (!editingSubscription) return;

    // Captura tudo antes de alterar o estado
    const snapId          = editingSubscription.id;
    const snapClientId    = editingSubscription.client_id;
    const snapPlanName    = editingSubscription.plan_name;
    const snapValue       = editingSubscription.value;
    const snapStatus      = editingSubscription.status;
    const snapNextPayment = editingSubscription.next_payment;
    const snapClients     = editingSubscription.clients;

    const result = await updateSubscription(snapId, {
      plan_name:    snapPlanName,
      value:        snapValue,
      status:       snapStatus,
      next_payment: snapNextPayment,
    });

    if (result) {
      setIsEditDialogOpen(false);
      setEditingSubscription(null);

      // result.clients vem do banco com email+phone
      const freshClients = (result as any).clients;
      const clientName   = freshClients?.name  || snapClients?.name  || 'Cliente';
      const clientPhone  = freshClients?.phone || snapClients?.phone || null;
      const clientEmail  = freshClients?.email || snapClients?.email || null;

      if (snapStatus === 'active') {
        // Fire-and-forget: verifica D-5 ou D-0 e dispara WhatsApp + Email na hora
        sendReminderIfNeeded({
          subscriptionId: snapId,
          clientId:       snapClientId,
          clientName,
          clientPhone,
          clientEmail,
          planName:       snapPlanName,
          amount:         Number(snapValue),
          nextPayment:    snapNextPayment,
        });
      }
    }
  };



  const handleDeleteSubscription = async (subscriptionId: string) => {
    await deleteSubscription(subscriptionId);
  };

  // Retorna a URL do link de cobrança do ciclo atual (cria se ainda não existir)
  const getSubscriptionPaymentUrl = async (subscription: Subscription): Promise<string | null> => {
    const link = await ensureSubscriptionPaymentLink({
      id: subscription.id,
      client_id: subscription.client_id,
      value: Number(subscription.value),
      next_payment: subscription.next_payment,
      status: subscription.status,
    });
    return link?.token ? buildSubscriptionPaymentUrl(link.token, PUBLIC_APP_URL) : null;
  };

  const handleGenerateCharge = async (subscription: Subscription) => {
    if (subscription.status !== 'active') {
      toast.error('Ative a assinatura para gerar o link de cobrança.');
      return;
    }

    setGeneratingChargeId(subscription.id);
    try {
      const url = await getSubscriptionPaymentUrl(subscription);
      if (!url) {
        toast.error('Não foi possível gerar o link de cobrança.');
        return;
      }
      await navigator.clipboard.writeText(url).catch(() => undefined);
      toast.success('Link de cobrança copiado! O cliente pode pagar via PIX ou cartão.', {
        description: url,
      });
    } catch (error: any) {
      console.error('Error generating payment link:', error);
      toast.error(error.message || 'Erro ao gerar link de cobrança.');
    } finally {
      setGeneratingChargeId(null);
    }
  };

  const openWhatsAppForSubscription = async (subscription: Subscription) => {
    let paymentLink: string | null = null;
    if (subscription.status === 'active') {
      try {
        paymentLink = await getSubscriptionPaymentUrl(subscription);
      } catch (err) {
        console.error('Error loading payment link for WhatsApp:', err);
      }
    }
    setWhatsappParams({
      clientId: subscription.client_id,
      clientName: subscription.clients?.name || 'Cliente',
      clientPhone: subscription.clients?.phone || null,
      type: 'subscription',
      amount: Number(subscription.value),
      description: subscription.plan_name,
      dueDate: subscription.next_payment,
      paymentLink,
    });
    setWhatsappModalOpen(true);
  };

  const handleMarkSubscriptionPaid = async (subscription: Subscription) => {
    if (!subscription.clients) {
      toast.error('Cliente não encontrado para esta assinatura.');
      return;
    }

    setMarkingPaidId(subscription.id);

    try {
      const planName = subscription.plan_name;
      const clientName = subscription.clients?.name || 'Cliente';
      const clientPhone = subscription.clients?.phone || null;
      const amount = Number(subscription.value);

      // 1. Find pending payment for this subscription
      const { data: pendingPayment } = await supabase
        .from('payments')
        .select('*')
        .eq('subscription_id', subscription.id)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      const paidAt = new Date().toISOString();
      let paidPaymentId: string | null = null;

      if (pendingPayment) {
        await supabase
          .from('payments')
          .update({ status: 'paid', paid_at: paidAt })
          .eq('id', pendingPayment.id);
        paidPaymentId = pendingPayment.id;
      } else {
        const { data: newPayment } = await supabase
          .from('payments')
          .insert({
            subscription_id: subscription.id,
            client_id: subscription.client_id,
            amount,
            status: 'paid',
            paid_at: paidAt,
            payment_method: 'manual',
            description: `Pagamento manual - ${planName}`,
          })
          .select()
          .single();
        paidPaymentId = newPayment?.id || null;
      }

      // 2. Dá baixa no link do ciclo, emite NF, avança para o próximo mês e gera o novo link
      const cycle = await advanceSubscriptionCycleClient({
        subscriptionId: subscription.id,
        paymentId: paidPaymentId,
        paymentMethod: pendingPayment?.payment_method || 'manual',
        paidAt,
      });

      // Garante NF caso o fallback (sem RPC) tenha sido usado
      if (paidPaymentId) {
        const { data: existingInvoice } = await supabase
          .from('invoices')
          .select('id')
          .eq('payment_id', paidPaymentId)
          .maybeSingle();

        if (!existingInvoice) {
          const year = new Date().getFullYear();
          const month = String(new Date().getMonth() + 1).padStart(2, '0');
          await supabase.from('invoices').insert({
            payment_id: paidPaymentId,
            client_id: subscription.client_id,
            number: `NF-${year}${month}-${paidPaymentId.slice(-4).toUpperCase()}`,
            amount: pendingPayment?.amount ?? amount,
            status: 'issued',
            description: `Valor pago referente ao plano ativo: ${planName}`,
          });
        }
      }

      await refetchSubscriptions();
      const nextLinkUrl = cycle.newLinkToken
        ? buildSubscriptionPaymentUrl(cycle.newLinkToken, PUBLIC_APP_URL)
        : null;

      // 4. Send WhatsApp confirmation if client has phone
      if (clientPhone) {
        const formattedAmount = amount.toFixed(2).replace('.', ',');
        try {
          const { data: templateData } = await supabase
            .from('whatsapp_templates')
            .select('*')
            .eq('template_key', 'payment_confirmed')
            .eq('is_active', true)
            .maybeSingle();

          let message: string;
          let sendImage = true;
          let imageUrl: string | undefined;
          let sendButton = true;
          let buttonText: string | undefined;
          let buttonUrl: string | undefined;

          if (templateData) {
            message = templateData.message_template
              .replace(/\{\{client_name\}\}/g, clientName)
              .replace(/\{\{amount\}\}/g, `R$ ${formattedAmount}`)
              .replace(/\{\{plan_name\}\}/g, planName)
              .replace(/\{\{payment_link\}\}/g, nextLinkUrl || `${PUBLIC_APP_URL}/cliente`);
            imageUrl = templateData.image_url || undefined;
            sendImage = !!templateData.image_url;
            sendButton = templateData.button_enabled;
            buttonText = templateData.button_text || undefined;
            buttonUrl = templateData.button_url || undefined;
          } else {
            message = `Ola ${clientName}! 💈\n\n✅ *Pagamento confirmado!*\n\nRecebemos seu pagamento de *R$ ${formattedAmount}* referente ao plano *${planName}* com sucesso.\n\nObrigado por manter sua assinatura em dia!\n\nQualquer duvida, estamos a disposicao.`;
          }

          let formattedPhone = clientPhone.replace(/\D/g, '');
          if (!formattedPhone.startsWith('55')) formattedPhone = '55' + formattedPhone;

          await supabase.functions.invoke('whatsapp-send', {
            body: {
              phone: formattedPhone,
              message,
              clientId: subscription.client_id,
              type: 'payment_confirmed_manual',
              sendImage,
              imageUrl,
              sendButton,
              buttonText,
              buttonUrl,
            },
          });
        } catch (whatsappError) {
          console.error('Error sending WhatsApp:', whatsappError);
        }
      }

      toast.success('Pagamento confirmado! Vencimento atualizado e novo link do próximo mês gerado.');

    } catch (error) {
      console.error('Error marking subscription as paid:', error);
      toast.error('Erro ao confirmar pagamento da assinatura');
    } finally {
      setMarkingPaidId(null);
    }
  };

  const openDetailsDialog = (subscription: Subscription) => {
    setSelectedSubscription(subscription);
    setIsDetailsDialogOpen(true);
  };

  const getDaysUntilExpiration = (nextPayment: string) => {
    const paymentDate = new Date(nextPayment);
    const today = new Date();
    // Use differenceInCalendarDays to count calendar days, not 24h periods
    return differenceInCalendarDays(paymentDate, today);
  };

  const getExpirationStatus = (nextPayment: string) => {
    const days = getDaysUntilExpiration(nextPayment);
    const paymentDate = new Date(nextPayment);
    
    if (isPast(paymentDate) && !isToday(paymentDate)) {
      return { label: 'Vencido', color: 'text-destructive', bgColor: 'bg-destructive/10', days: Math.abs(days) };
    }
    if (isToday(paymentDate)) {
      return { label: 'Vence hoje', color: 'text-warning', bgColor: 'bg-warning/10', days: 0 };
    }
    if (days <= 3) {
      return { label: `${days} dias`, color: 'text-warning', bgColor: 'bg-warning/10', days };
    }
    if (days <= 7) {
      return { label: `${days} dias`, color: 'text-orange-500', bgColor: 'bg-orange-500/10', days };
    }
    return { label: `${days} dias`, color: 'text-success', bgColor: 'bg-success/10', days };
  };

  const columns = [
    {
      key: 'client',
      header: 'Cliente',
      render: (item: Subscription) => (
        <div>
          <p className="font-medium text-foreground text-sm">{item.clients?.name || 'N/A'}</p>
          <p className="text-xs text-muted-foreground">{item.plan_name}</p>
        </div>
      ),
    },
    {
      key: 'value',
      header: 'Valor',
      render: (item: Subscription) => (
        <span className="font-semibold text-foreground text-sm">{formatCurrency(Number(item.value))}</span>
      ),
    },
    {
      key: 'nextPayment',
      header: 'Vencimento',
      hideOnMobile: true,
      render: (item: Subscription) => {
        const status = getExpirationStatus(item.next_payment);
        return (
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Calendar className="w-3.5 h-3.5 text-muted-foreground" />
              <span className="text-foreground text-sm font-medium">
                {formatBrazilDate(item.next_payment)}
              </span>
            </div>
            <div className={`flex items-center gap-1.5 px-2 py-0.5 rounded-full w-fit ${status.bgColor}`}>
              {status.label === 'Vencido' && <AlertTriangle className="w-3 h-3 text-destructive" />}
              <span className={`text-xs font-medium ${status.color}`}>
                {status.label === 'Vencido' ? `Vencido há ${status.days} dias` : status.label}
              </span>
            </div>
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (item: Subscription) => <StatusBadge status={item.status} />,
    },
    {
      key: 'actions',
      header: '',
      render: (item: Subscription) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8">
              <MoreHorizontal className="w-4 h-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="glass-card border-border/50">
            <DropdownMenuItem onClick={() => openDetailsDialog(item)}>
              <Search className="w-4 h-4 mr-2" />
              Ver detalhes
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => openEditDialog(item)}>
              <Pencil className="w-4 h-4 mr-2" />
              Editar
            </DropdownMenuItem>
            {item.status === 'active' && (
              <DropdownMenuItem 
                onClick={() => handleMarkSubscriptionPaid(item)}
                disabled={markingPaidId === item.id}
              >
                {markingPaidId === item.id ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <CheckCircle className="w-4 h-4 mr-2" />
                )}
                {markingPaidId === item.id ? 'Processando...' : 'Marcar como paga'}
              </DropdownMenuItem>
            )}
            {item.status === 'active' && (
              <DropdownMenuItem 
                onClick={() => handleGenerateCharge(item)}
                disabled={generatingChargeId === item.id}
              >
                {generatingChargeId === item.id ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <Link className="w-4 h-4 mr-2" />
                )}
                {generatingChargeId === item.id ? 'Gerando...' : 'Copiar link de cobrança'}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem 
              onSelect={() => {
                setTimeout(() => {
                  void openWhatsAppForSubscription(item);
                }, 100);
              }}
              disabled={sendingReminderId === item.client_id || !item.clients?.phone}
            >
              {sendingReminderId === item.client_id ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <WhatsAppIcon className="w-4 h-4 mr-2" />
              )}
              {!item.clients?.phone ? 'Sem telefone' : sendingReminderId === item.client_id ? 'Enviando...' : 'Enviar WhatsApp'}
            </DropdownMenuItem>
            <DropdownMenuItem 
              className="text-destructive"
              onClick={() => handleDeleteSubscription(item.id)}
            >
              <Trash2 className="w-4 h-4 mr-2" />
              Remover
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];

  return (
    <DashboardLayout 
      title="Assinaturas" 
      subtitle="Gerencie as assinaturas e planos dos clientes"
    >
      {/* Header Actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:gap-4 mb-4 sm:mb-6">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
          <Input
            placeholder="Buscar assinatura..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-10 bg-secondary/50 border-border/50 h-10 sm:h-11"
          />
        </div>
        
        <div className="flex flex-wrap gap-2 sm:gap-3">
          <Select
            value={dateFilterPreset}
            onValueChange={(val: string) => {
              setDateFilterPreset(val);
              if (val !== 'custom') {
                setDateFrom('');
                setDateTo('');
              }
            }}
          >
            <SelectTrigger className="h-10 sm:h-11 w-[195px] bg-secondary/50 border-border/50">
              <Calendar className="w-4 h-4 mr-2 text-muted-foreground shrink-0" />
              <SelectValue placeholder="Data de vencimento" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectLabel>Período</SelectLabel>
                <SelectItem value="all">Todas as datas</SelectItem>
                <SelectItem value="overdue">Em atraso</SelectItem>
                <SelectItem value="today">Vence hoje</SelectItem>
                <SelectItem value="next7">Próximos 7 dias</SelectItem>
                <SelectItem value="this_month">Este mês</SelectItem>
                <SelectItem value="next_month">Próximo mês</SelectItem>
                <SelectItem value="custom">Período personalizado</SelectItem>
              </SelectGroup>
              {dueDayOptions.length > 0 && (
                <>
                  <SelectSeparator />
                  <SelectGroup>
                    <SelectLabel>Dia de vencimento</SelectLabel>
                    {dueDayOptions.map(({ day, count }) => (
                      <SelectItem key={day} value={`day:${day}`}>
                        Dia {day} ({count})
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </>
              )}
            </SelectContent>
          </Select>

          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-10 sm:h-11 w-[160px] bg-secondary/50 border-border/50">
              <Filter className="w-4 h-4 mr-2 text-muted-foreground shrink-0" />
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os status</SelectItem>
              {subscriptionStatusOptions.map((status) => (
                <SelectItem key={status} value={status}>
                  {statusFilterLabels[status] ?? status}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {activeFiltersCount > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="h-10 sm:h-11 gap-2 border-border/50 bg-secondary/50"
              onClick={clearAllFilters}
            >
              <X className="w-4 h-4" />
              <span className="hidden sm:inline">Limpar filtros</span>
              <Badge className="h-5 px-1.5 text-[10px] bg-primary text-primary-foreground">
                {activeFiltersCount}
              </Badge>
            </Button>
          )}
          
          <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
            <DialogTrigger asChild>
              <Button size="sm" className="h-10 sm:h-11 gap-2 flex-1 sm:flex-none">
                <Plus className="w-4 h-4" />
                <span>Nova</span>
              </Button>
            </DialogTrigger>
            <DialogContent className="glass-card border-border/50 max-w-[95vw] sm:max-w-md mx-auto">
              <DialogHeader>
                <DialogTitle className="font-heading text-xl">Nova Cobrança</DialogTitle>
                <DialogDescription>
                  Crie uma nova cobrança para um cliente.
                </DialogDescription>
              </DialogHeader>
              
              <Tabs defaultValue="recurring" className="w-full mt-4">
                <TabsList className="w-full grid grid-cols-3 mb-4 h-auto p-1 bg-secondary/30">
                  <TabsTrigger value="recurring" className="flex flex-col sm:flex-row gap-1 sm:gap-2 py-2 text-[10px] sm:text-xs">
                    <Calendar className="w-3.5 h-3.5" />
                    <span>Recorrente</span>
                  </TabsTrigger>
                  <TabsTrigger value="single" className="flex flex-col sm:flex-row gap-1 sm:gap-2 py-2 text-[10px] sm:text-xs">
                    <Receipt className="w-3.5 h-3.5" />
                    <span>Única</span>
                  </TabsTrigger>
                  <TabsTrigger value="register" className="flex flex-col sm:flex-row gap-1 sm:gap-2 py-2 text-[10px] sm:text-xs">
                    <CheckCircle className="w-3.5 h-3.5" />
                    <span>Registrar</span>
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="recurring" className="space-y-4">
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Cliente *</label>
                    <ClientSearchSelect
                      clients={clients}
                      value={newSubscription.clientId}
                      onChange={(value) => setNewSubscription({ ...newSubscription, clientId: value })}
                      placeholder="Buscar por nome, CPF/CNPJ, email ou telefone..."
                    />
                  </div>
                  
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Nome do Plano *</label>
                    <Input
                      placeholder="Ex: Plano Empresarial"
                      value={newSubscription.planName}
                      onChange={(e) => setNewSubscription({ ...newSubscription, planName: e.target.value })}
                      className="bg-secondary/50 border-border/50"
                    />
                  </div>
                  
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Valor Mensal (R$) *</label>
                    <Input
                      type="number"
                      placeholder="299.90"
                      value={newSubscription.value}
                      onChange={(e) => setNewSubscription({ ...newSubscription, value: e.target.value })}
                      className="bg-secondary/50 border-border/50"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium">Data de Vencimento *</label>
                    <Input
                      type="date"
                      value={newSubscription.dueDate}
                      onChange={(e) => setNewSubscription({ ...newSubscription, dueDate: e.target.value })}
                      className="bg-secondary/50 border-border/50"
                    />
                  </div>
                  
                  <div className="flex gap-3 pt-4">
                    <Button 
                      variant="outline" 
                      className="flex-1 border-border/50"
                      onClick={() => setIsDialogOpen(false)}
                    >
                      Cancelar
                    </Button>
                    <Button className="flex-1" onClick={handleAddSubscription}>
                      Criar Assinatura
                    </Button>
                  </div>
                </TabsContent>

                <TabsContent value="single" className="space-y-4">
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Cliente *</label>
                    <ClientSearchSelect
                      clients={clients}
                      value={newCharge.clientId}
                      onChange={(value) => setNewCharge({ ...newCharge, clientId: value })}
                      placeholder="Buscar por nome, CPF/CNPJ, email ou telefone..."
                    />
                  </div>
                  
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Valor (R$) *</label>
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="0,00"
                      value={newCharge.value}
                      onChange={(e) => setNewCharge({ ...newCharge, value: e.target.value })}
                      className="bg-secondary/50 border-border/50"
                    />
                  </div>
                  
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Vencimento *</label>
                    <Input
                      type="date"
                      value={newCharge.dueDate}
                      onChange={(e) => setNewCharge({ ...newCharge, dueDate: e.target.value })}
                      className="bg-secondary/50 border-border/50"
                    />
                  </div>
                  
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Método de Pagamento *</label>
                    <div className="flex items-center gap-2 p-3 bg-secondary/50 border border-border/50 rounded-md">
                      <QrCode className="w-4 h-4" />
                      <span>PIX</span>
                    </div>
                  </div>
                  
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Descrição</label>
                    <Input
                      placeholder="Descrição da cobrança"
                      value={newCharge.description}
                      onChange={(e) => setNewCharge({ ...newCharge, description: e.target.value })}
                      className="bg-secondary/50 border-border/50"
                    />
                  </div>
                  
                  <div className="flex gap-3 pt-4">
                    <Button 
                      variant="outline" 
                      className="flex-1 border-border/50"
                      onClick={() => setIsDialogOpen(false)}
                      disabled={isCreatingCharge}
                    >
                      Cancelar
                    </Button>
                    <Button 
                      className="flex-1" 
                      onClick={handleCreateSingleCharge}
                      disabled={isCreatingCharge}
                    >
                      {isCreatingCharge ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Criar Cobrança'}
                    </Button>
                  </div>
                </TabsContent>

                <TabsContent value="register" className="space-y-4">
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Cliente *</label>
                    <ClientSearchSelect
                      clients={clients}
                      value={newManualPayment.clientId}
                      onChange={(value) => setNewManualPayment({ ...newManualPayment, clientId: value })}
                      placeholder="Buscar por nome, CPF/CNPJ, email ou telefone..."
                    />
                  </div>
                  
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Valor Pago (R$) *</label>
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="0,00"
                      value={newManualPayment.value}
                      onChange={(e) => setNewManualPayment({ ...newManualPayment, value: e.target.value })}
                      className="bg-secondary/50 border-border/50"
                    />
                  </div>
                  
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Data do Pagamento *</label>
                    <Input
                      type="date"
                      value={newManualPayment.paidAt}
                      onChange={(e) => setNewManualPayment({ ...newManualPayment, paidAt: e.target.value })}
                      className="bg-secondary/50 border-border/50"
                    />
                  </div>
                  
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Forma de Pagamento *</label>
                    <Select
                      value={newManualPayment.paymentMethod}
                      onValueChange={(value) => setNewManualPayment({ ...newManualPayment, paymentMethod: value as any })}
                    >
                      <SelectTrigger className="bg-secondary/50 border-border/50">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="glass-card border-border/50">
                        <SelectItem value="PIX">PIX</SelectItem>
                        <SelectItem value="DINHEIRO">Dinheiro</SelectItem>
                        <SelectItem value="TRANSFERENCIA">Transferência</SelectItem>
                        <SelectItem value="OUTRO">Outro</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Descrição / Referência</label>
                    <Input
                      placeholder="Ex: Ref. serviço extra ou mensalidade manual"
                      value={newManualPayment.description}
                      onChange={(e) => setNewManualPayment({ ...newManualPayment, description: e.target.value })}
                      className="bg-secondary/50 border-border/50"
                    />
                  </div>
                  
                  <div className="flex gap-3 pt-4">
                    <Button 
                      variant="outline" 
                      className="flex-1 border-border/50"
                      onClick={() => setIsDialogOpen(false)}
                      disabled={isRegisteringPayment}
                    >
                      Cancelar
                    </Button>
                    <Button 
                      className="flex-1" 
                      onClick={handleRegisterManualPayment}
                      disabled={isRegisteringPayment}
                    >
                      {isRegisteringPayment ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Registrar'}
                    </Button>
                  </div>
                </TabsContent>
              </Tabs>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {dateFilterPreset === 'custom' && (
        <div className="flex flex-wrap items-end gap-3 mb-4 p-3 rounded-lg bg-secondary/30 border border-border/40">
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">Vencimento de</label>
            <Input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="h-9 w-40 bg-secondary/50 border-border/50"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">Até</label>
            <Input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="h-9 w-40 bg-secondary/50 border-border/50"
            />
          </div>
          <Button variant="ghost" size="sm" className="h-9 gap-1.5 text-xs" onClick={clearAllFilters}>
            <X className="w-3.5 h-3.5" />
            Limpar
          </Button>
        </div>
      )}

      {activeFiltersCount > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <p className="text-xs text-muted-foreground">
            Exibindo <span className="font-semibold text-foreground">{filteredSubscriptions.length}</span> de{' '}
            <span className="font-semibold text-foreground">{subscriptions.length}</span> assinaturas
          </p>
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs gap-1" onClick={clearAllFilters}>
            <X className="w-3 h-3" />
            Limpar filtros
          </Button>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-4 mb-4 sm:mb-6">
        <div className="glass-card p-3 sm:p-4 text-center">
          <p className="text-xl sm:text-2xl font-bold text-foreground">{filteredSubscriptions.length}</p>
          <p className="text-xs sm:text-sm text-muted-foreground">Total</p>
        </div>
        <div className="glass-card p-3 sm:p-4 text-center">
          <p className="text-xl sm:text-2xl font-bold text-success">{filteredSubscriptions.filter(s => s.status === 'active').length}</p>
          <p className="text-xs sm:text-sm text-muted-foreground">Ativas</p>
        </div>
        <div className="glass-card p-3 sm:p-4 text-center">
          <p className="text-xl sm:text-2xl font-bold text-warning">{filteredSubscriptions.filter(s => s.status === 'pending').length}</p>
          <p className="text-xs sm:text-sm text-muted-foreground">Pendentes</p>
        </div>
        <div className="glass-card p-3 sm:p-4 text-center">
          <p className="text-lg sm:text-xl font-bold text-primary">{formatCurrency(displayedRevenue)}</p>
          <p className="text-xs sm:text-sm text-muted-foreground">{revenueLabel}</p>
        </div>
      </div>

      {/* Table */}
      {loading ? (
        <div className="glass-card p-8 text-center">
          <p className="text-muted-foreground">Carregando...</p>
        </div>
      ) : (
        <DataTable data={filteredSubscriptions} columns={columns} />
      )}

      {/* Edit Subscription Dialog */}
      <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
        <DialogContent className="glass-card border-border/50 max-w-[95vw] sm:max-w-md mx-auto">
          <DialogHeader>
            <DialogTitle className="font-heading text-xl">Editar Assinatura</DialogTitle>
            <DialogDescription>
              Atualize as informações da assinatura.
            </DialogDescription>
          </DialogHeader>
          
          {editingSubscription && (
            <div className="space-y-4 mt-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Cliente</label>
                <Input
                  value={editingSubscription.clients?.name || 'N/A'}
                  disabled
                  className="bg-secondary/50 border-border/50 opacity-60"
                />
              </div>
              
              <div className="space-y-2">
                <label className="text-sm font-medium">Nome do Plano *</label>
                <Input
                  placeholder="Ex: Plano Empresarial"
                  value={editingSubscription.plan_name}
                  onChange={(e) => setEditingSubscription({ ...editingSubscription, plan_name: e.target.value })}
                  className="bg-secondary/50 border-border/50"
                />
              </div>
              
              <div className="space-y-2">
                <label className="text-sm font-medium">Valor Mensal (R$) *</label>
                <Input
                  type="number"
                  placeholder="299.90"
                  value={editingSubscription.value}
                  onChange={(e) => setEditingSubscription({ ...editingSubscription, value: parseFloat(e.target.value) || 0 })}
                  className="bg-secondary/50 border-border/50"
                />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Data de Vencimento *</label>
                <Input
                  type="date"
                  value={formatDateForInput(editingSubscription.next_payment)}
                  onChange={(e) => setEditingSubscription({ ...editingSubscription, next_payment: inputDateToISO(e.target.value) })}
                  className="bg-secondary/50 border-border/50"
                />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Status</label>
                <Select
                  value={editingSubscription.status}
                  onValueChange={(value) => setEditingSubscription({ ...editingSubscription, status: value })}
                >
                  <SelectTrigger className="bg-secondary/50 border-border/50">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="glass-card border-border/50">
                    <SelectItem value="active">Ativa</SelectItem>
                    <SelectItem value="pending">Pendente</SelectItem>
                    <SelectItem value="cancelled">Cancelada</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              
              <div className="flex gap-3 pt-4">
                <Button 
                  variant="outline" 
                  className="flex-1 border-border/50"
                  onClick={() => {
                    setIsEditDialogOpen(false);
                    setEditingSubscription(null);
                  }}
                >
                  Cancelar
                </Button>
                <Button className="flex-1" onClick={handleUpdateSubscription}>
                  Salvar
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Details Dialog */}
      <Dialog open={isDetailsDialogOpen} onOpenChange={setIsDetailsDialogOpen}>
        <DialogContent className="glass-card border-border/50 max-w-[95vw] sm:max-w-md mx-auto">
          <DialogHeader>
            <DialogTitle className="font-heading text-xl">Detalhes da Assinatura</DialogTitle>
            <DialogDescription>
              Informações completas da assinatura.
            </DialogDescription>
          </DialogHeader>
          
          {selectedSubscription && (
            <div className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Cliente</label>
                  <p className="text-sm font-medium text-foreground">{selectedSubscription.clients?.name || 'N/A'}</p>
                </div>
                
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Plano</label>
                  <p className="text-sm font-medium text-foreground">{selectedSubscription.plan_name}</p>
                </div>
                
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Valor Mensal</label>
                  <p className="text-sm font-medium text-foreground">{formatCurrency(Number(selectedSubscription.value))}</p>
                </div>
                
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Status</label>
                  <StatusBadge status={selectedSubscription.status} />
                </div>
                
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Próximo Vencimento</label>
                  <p className="text-sm font-medium text-foreground">{formatBrazilDate(selectedSubscription.next_payment)}</p>
                </div>
                
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Data de Início</label>
                  <p className="text-sm font-medium text-foreground">{formatBrazilDate(selectedSubscription.start_date)}</p>
                </div>
                
                <div className="space-y-1 col-span-2">
                  <label className="text-xs font-medium text-muted-foreground">Data de Criação</label>
                  <p className="text-sm font-medium text-foreground">{formatBrazilDate(selectedSubscription.created_at)}</p>
                </div>
              </div>
              
              <div className="flex gap-3 pt-4">
                <Button 
                  variant="outline" 
                  className="flex-1 border-border/50"
                  onClick={() => setIsDetailsDialogOpen(false)}
                >
                  Fechar
                </Button>
                <Button 
                  className="flex-1" 
                  onClick={() => {
                    setIsDetailsDialogOpen(false);
                    handleGenerateCharge(selectedSubscription);
                  }}
                  disabled={generatingChargeId === selectedSubscription.id || selectedSubscription.status !== 'active'}
                >
                  {generatingChargeId === selectedSubscription.id ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Gerando...
                    </>
                  ) : (
                    <>
                      <Link className="w-4 h-4 mr-2" />
                      Copiar link de cobrança
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <WhatsAppSendModal
        open={whatsappModalOpen}
        onOpenChange={setWhatsappModalOpen}
        params={whatsappParams}
        onSendViaApi={sendReminder}
        sendingId={sendingReminderId}
      />
    </DashboardLayout>
  );
};

export default Subscriptions;
