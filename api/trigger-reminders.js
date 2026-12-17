// DESATIVADO: os lembretes automáticos de WhatsApp agora são disparados só pelo
// pg_cron do Supabase (job "daily-whatsapp-auto-reminders"), que já envia o
// segredo interno. Manter dois agendadores gerava disparos duplicados.
export default function handler(req, res) {
  return res.status(410).json({ error: 'Desativado: os lembretes rodam pelo cron do Supabase.' });
}
