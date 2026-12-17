// Vercel Serverless Function — chamada pelo Cron às 09:00 BRT (12:00 UTC)
// Dispara os lembretes automáticos do WhatsApp (D-0 e D-1)
//
// Segurança:
//  - Só aceita chamadas do Vercel Cron (header Authorization: Bearer <CRON_SECRET>)
//  - Chama a Edge Function com o header x-internal-secret (INTERNAL_FUNCTION_SECRET)
//
// Variáveis de ambiente necessárias na Vercel:
//   CRON_SECRET, INTERNAL_FUNCTION_SECRET, VITE_SUPABASE_URL (ou SUPABASE_URL), VITE_SUPABASE_PUBLISHABLE_KEY

import crypto from 'node:crypto';

const SUPABASE_URL =
  process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://bevahgtmcdicyhjnrylk.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '';

function safeEqual(a, b) {
  const ab = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  if (!ab.length || ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const cronSecret = process.env.CRON_SECRET || '';
  const auth = req.headers['authorization'] || '';
  if (!cronSecret || !safeEqual(auth, `Bearer ${cronSecret}`)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const internalSecret = process.env.INTERNAL_FUNCTION_SECRET || '';
  if (!internalSecret) {
    return res.status(500).json({ error: 'INTERNAL_FUNCTION_SECRET não configurado' });
  }

  try {
    const timestamp = new Date().toISOString();
    console.log('[Cron 09h BRT] Disparando whatsapp-auto-reminders às', timestamp);

    const response = await fetch(`${SUPABASE_URL}/functions/v1/whatsapp-auto-reminders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(SUPABASE_PUBLISHABLE_KEY ? { apikey: SUPABASE_PUBLISHABLE_KEY } : {}),
        'x-internal-secret': internalSecret,
      },
      body: JSON.stringify({ source: 'vercel-cron-09h' }),
    });

    const data = await response.json().catch(() => ({}));
    console.log('[Cron 09h BRT] Status:', response.status);

    return res.status(200).json({ success: response.ok, timestamp, result: data });
  } catch (err) {
    console.error('[Cron 09h BRT] Erro:', err.message);
    return res.status(500).json({ error: 'Erro ao disparar lembretes' });
  }
}
