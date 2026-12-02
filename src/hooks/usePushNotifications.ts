/**
 * usePushNotifications.ts
 * Hook singleton para integração com OneSignal v16 no admin P-CON.
 */

import { useState, useEffect, useCallback } from 'react';
import OneSignal from 'react-onesignal';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';

export const ONESIGNAL_APP_ID =
  import.meta.env.VITE_ONESIGNAL_APP_ID || 'feac18d5-33dd-491d-9d39-de9db514141b';
export const ONESIGNAL_SAFARI_WEB_ID =
  import.meta.env.VITE_ONESIGNAL_SAFARI_WEB_ID ||
  'web.onesignal.auto.276b1587-9df2-49f1-886b-c818bd2e0d3c';

export type PushPermissionStatus = 'loading' | 'granted' | 'denied' | 'default' | 'unsupported';

export interface PushNotificationState {
  isSupported: boolean;
  isInitialized: boolean;
  isSubscribed: boolean;
  permission: PushPermissionStatus;
  isLoading: boolean;
  userId: string | null;
}

const isSupportedBrowser = (): boolean =>
  typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator;

let sharedState: PushNotificationState = {
  isSupported: isSupportedBrowser(),
  isInitialized: false,
  isSubscribed: false,
  permission: isSupportedBrowser()
    ? (Notification.permission as PushPermissionStatus)
    : 'unsupported',
  isLoading: false,
  userId: null,
};

const listeners = new Set<(state: PushNotificationState) => void>();
let initPromise: Promise<boolean> | null = null;
let sdkListenersAttached = false;

const updateSharedState = (patch: Partial<PushNotificationState>) => {
  sharedState = { ...sharedState, ...patch };
  listeners.forEach((listener) => listener(sharedState));
};

const syncOneSignalState = async () => {
  if (!isSupportedBrowser()) return;
  try {
    const permission = Notification.permission as PushPermissionStatus;
    const optedIn = Boolean(OneSignal.User.PushSubscription.optedIn);
    const subId = OneSignal.User.PushSubscription.id ?? null;

    updateSharedState({
      permission,
      isSubscribed: optedIn && Boolean(subId),
      userId: subId,
    });
  } catch {
    // SDK ainda carregando
  }
};

const ensureOneSignalInitialized = async (): Promise<boolean> => {
  if (!isSupportedBrowser()) {
    updateSharedState({ isSupported: false, permission: 'unsupported', isLoading: false });
    return false;
  }

  if (!ONESIGNAL_APP_ID) {
    updateSharedState({ isLoading: false });
    return false;
  }

  if (sharedState.isInitialized) {
    await syncOneSignalState();
    return true;
  }

  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    updateSharedState({ isLoading: true });
    try {
      await OneSignal.init({
        appId: ONESIGNAL_APP_ID,
        safari_web_id: ONESIGNAL_SAFARI_WEB_ID,
        allowLocalhostAsSecureOrigin: true,
        autoResubscribe: true,
        persistNotification: true,
        serviceWorkerPath: 'OneSignalSDKWorker.js',
        serviceWorkerParam: { scope: '/' },
        notifyButton: { enable: false },
        welcomeNotification: {
          disable: false,
          title: 'P-CON CONSTRUNET',
          message: 'Notificações push ativadas com sucesso!',
          url: 'https://www.pconassinantes.site/notifications',
        },
        promptOptions: {
          slidedown: {
            prompts: [
              {
                type: 'push',
                autoPrompt: false,
                delay: { pageViews: 1, timeDelay: 0 },
                text: {
                  actionMessage: 'Receba alertas de vendas, pagamentos e cobranças em tempo real.',
                  acceptButton: 'Ativar',
                  cancelButton: 'Agora não',
                },
              },
            ],
          },
        },
      });

      try {
        await OneSignal.login('admin-user');
      } catch (loginErr) {
        console.warn('[OneSignal] login aviso:', loginErr);
      }

      // Se o navegador já havia concedido permissão antes (ou após troca de App ID), tenta opt-in automático
      if (Notification.permission === 'granted' && !OneSignal.User.PushSubscription.optedIn) {
        try {
          await OneSignal.User.PushSubscription.optIn();
        } catch (optInErr) {
          console.warn('[OneSignal] auto opt-in aviso:', optInErr);
        }
      }

      if (!sdkListenersAttached) {
        sdkListenersAttached = true;
        OneSignal.User.PushSubscription.addEventListener('change', () => {
          void syncOneSignalState();
        });
        OneSignal.Notifications.addEventListener('permissionChange', () => {
          void syncOneSignalState();
        });
      }

      updateSharedState({ isInitialized: true, isLoading: false });
      await syncOneSignalState();
      return true;
    } catch (error) {
      console.error('[OneSignal] Erro na inicialização:', error);
      initPromise = null;
      updateSharedState({ isInitialized: false, isLoading: false });
      return false;
    }
  })();

  return initPromise;
};

export const usePushNotifications = (autoInit = true) => {
  const [state, setState] = useState<PushNotificationState>(sharedState);

  useEffect(() => {
    listeners.add(setState);
    setState(sharedState);

    if (autoInit) {
      void ensureOneSignalInitialized();
    }

    return () => {
      listeners.delete(setState);
    };
  }, [autoInit]);

  const enablePushNotifications = useCallback(async () => {
    updateSharedState({ isLoading: true });
    try {
      const ready = await ensureOneSignalInitialized();
      if (!ready) {
        toast.error('OneSignal ainda não inicializou neste navegador. Recarregue a página.');
        updateSharedState({ isLoading: false });
        return false;
      }

      await OneSignal.Notifications.requestPermission();
      const permission = Notification.permission as PushPermissionStatus;

      if (permission === 'granted') {
        try {
          await OneSignal.login('admin-user');
        } catch (loginErr) {
          console.warn('[OneSignal] login aviso no opt-in:', loginErr);
        }
        await OneSignal.User.PushSubscription.optIn();
        await syncOneSignalState();

        toast.success('Notificações push ativadas!', {
          description: 'Você receberá alertas de novas vendas e cobranças em tempo real.',
        });
        updateSharedState({ isLoading: false });
        return true;
      }

      toast.error(
        permission === 'denied'
          ? 'Notificações bloqueadas no navegador. Clique no cadeado para liberar.'
          : 'Permissão de notificação não concedida.'
      );
      updateSharedState({ isLoading: false, permission });
      return false;
    } catch (error) {
      console.error('[OneSignal] Erro ao ativar:', error);
      toast.error('Erro ao ativar notificações push.');
      updateSharedState({ isLoading: false });
      return false;
    }
  }, []);

  const disablePushNotifications = useCallback(async () => {
    updateSharedState({ isLoading: true });
    try {
      await ensureOneSignalInitialized();
      await OneSignal.User.PushSubscription.optOut();
      await syncOneSignalState();
      toast.success('Notificações push desativadas neste dispositivo.');
    } catch (error) {
      console.error('[OneSignal] Erro ao desativar:', error);
      toast.error('Erro ao desativar notificações.');
    } finally {
      updateSharedState({ isLoading: false });
    }
  }, []);

  const sendTestNotification = useCallback(async () => {
    if (!isSupportedBrowser() || Notification.permission !== 'granted') {
      toast.error('Ative as notificações push primeiro.');
      return;
    }

    updateSharedState({ isLoading: true });
    try {
      await syncOneSignalState();
      const subId = sharedState.userId;

      const { data: rpcData, error: rpcError } = await (supabase as any).rpc(
        'send_test_admin_push',
        { p_subscription_id: subId || null }
      );

      if (rpcError || !rpcData?.ok) {
        throw new Error(rpcError?.message || rpcData?.error || 'Falha ao enfileirar teste');
      }

      const requestId = rpcData.request_id;
      let statusResult: any = null;

      if (requestId) {
        for (let i = 0; i < 6; i++) {
          await new Promise((resolve) => setTimeout(resolve, 650));
          const { data: pollData } = await (supabase as any).rpc('get_push_http_status', {
            p_request_id: requestId,
          });
          if (pollData?.ready) {
            statusResult = pollData;
            break;
          }
        }
      }

      if (statusResult) {
        if (statusResult.error_msg) {
          throw new Error(statusResult.error_msg);
        }

        let bodyJson: any = {};
        try {
          bodyJson = JSON.parse(statusResult.body || '{}');
        } catch {
          bodyJson = {};
        }

        if (statusResult.status_code >= 200 && statusResult.status_code < 300 && bodyJson.ok) {
          const osData = bodyJson?.onesignal || {};
          const hasExplicitZeroRecipients =
            Object.prototype.hasOwnProperty.call(osData, 'recipients') &&
            Number(osData.recipients) === 0;

          if (osData.id && !hasExplicitZeroRecipients) {
            toast.success('Push enviado via OneSignal!', {
              description:
                typeof osData.recipients === 'number'
                  ? `${osData.recipients} dispositivo(s) notificado(s).`
                  : 'Verifique a notificação no seu dispositivo.',
            });
          } else {
            toast.warning('OneSignal aceitou o pedido, mas sem dispositivos ativos.', {
              description:
                'Aguarde alguns segundos ou clique em Desativar e Ativar Notificações novamente.',
            });
          }
          return;
        }

        const apiErr =
          bodyJson?.details?.errors?.[0] ||
          bodyJson?.error ||
          `HTTP ${statusResult.status_code}`;
        throw new Error(apiErr);
      }

      toast.info('Teste de push enviado ao OneSignal.', {
        description: 'Verifique se a notificação apareceu no dispositivo.',
      });
    } catch (error: any) {
      console.error('[OneSignal] Erro no teste real:', error);
      toast.error('Falha no envio real via OneSignal', {
        description: error?.message || 'Erro ao comunicar com /api/send-push.',
      });
    } finally {
      updateSharedState({ isLoading: false });
    }
  }, []);

  return {
    ...state,
    enablePushNotifications,
    disablePushNotifications,
    sendTestNotification,
  };
};
