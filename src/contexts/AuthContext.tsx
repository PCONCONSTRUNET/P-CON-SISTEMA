import { createContext, useContext, useEffect, useRef, useState, ReactNode, useCallback } from 'react';
import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { KNOWN_ADMIN_KEY } from '@/utils/storage';

/**
 * Autenticação do painel admin via Supabase Auth.
 *
 * Só é considerado admin quem:
 *  1. faz login com email/senha de um usuário do Supabase Auth, e
 *  2. está cadastrado na tabela public.admin_users.
 *
 * A mesma regra é aplicada no banco (função public.is_admin() nas políticas RLS)
 * e nas Edge Functions, então burlar esta tela não dá acesso a nenhum dado.
 */

interface AuthContextType {
  isAuthenticated: boolean;
  isLoading: boolean;
  user: { username: string; email: string } | null;
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
  skipRestore: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Chave antiga do login falso — removida para não sobrar lixo no navegador
const LEGACY_AUTH_KEY = 'pcon_auth';

const RESTORE_RETRY_MS = 3_000;

type AdminCheck = 'admin' | 'not-admin' | 'unknown';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function readKnownAdmin(): string | null {
  try { return localStorage.getItem(KNOWN_ADMIN_KEY); } catch { return null; }
}

function writeKnownAdmin(userId: string | null) {
  try {
    if (userId) localStorage.setItem(KNOWN_ADMIN_KEY, userId);
    else localStorage.removeItem(KNOWN_ADMIN_KEY);
  } catch { /* ignore */ }
}

/**
 * 'unknown' = não deu para verificar (rede, timeout, banco fora do ar).
 * Nunca trate como "não é admin": isso derrubaria uma sessão válida.
 */
async function checkIsAdmin(session: Session): Promise<AdminCheck> {
  try {
    // Token explícito: sem ele, uma falha ao renovar a sessão faria a chamada sair
    // como anônimo e o banco responderia "false" para um admin de verdade.
    const { data, error, status } = await supabase
      .rpc('is_admin' as never)
      .setHeader('Authorization', `Bearer ${session.access_token}`);
    if (!error) return (data as unknown) === true ? 'admin' : 'not-admin';

    console.error('[auth] Falha ao verificar admin:', error.message);
    // Token recusado: renova. Se a sessão não valer mais, o Supabase emite SIGNED_OUT.
    if (status === 401) await supabase.auth.refreshSession();
  } catch (err) {
    console.error('[auth] Falha ao verificar admin:', err);
  }
  return 'unknown';
}

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const restoreCancelledRef = useRef(false);

  const clearAuth = useCallback(() => {
    writeKnownAdmin(null);
    setSession(null);
    setIsAdmin(false);
  }, []);

  useEffect(() => {
    try { localStorage.removeItem(LEGACY_AUTH_KEY); } catch { /* ignore */ }

    restoreCancelledRef.current = false;
    const cancelled = () => restoreCancelledRef.current;

    const rejectNonAdmin = async () => {
      clearAuth();
      await supabase.auth.signOut({ scope: 'local' });
    };

    const restoreSession = async () => {
      while (!cancelled()) {
        let current: Session | null = null;
        let failed = false;
        try {
          const { data, error } = await supabase.auth.getSession();
          current = data.session;
          // Falha temporária ao renovar o token: a sessão continua salva, tenta de novo
          failed = !!error && isAuthRetryableFetchError(error);
        } catch (err) {
          console.error('[auth] Falha ao restaurar sessão:', err);
          failed = true;
        }
        if (cancelled()) return;

        if (!failed) {
          if (!current) {
            setIsLoading(false);
            return;
          }

          // Já confirmado antes neste navegador: abre na hora e confere em segundo plano
          const known = readKnownAdmin() === current.user.id;
          if (known) {
            setSession(current);
            setIsAdmin(true);
            setIsLoading(false);
          }

          const result = await checkIsAdmin(current);
          if (cancelled()) return;

          if (result === 'not-admin') {
            await rejectNonAdmin();
            setIsLoading(false);
            return;
          }
          if (result === 'admin') {
            writeKnownAdmin(current.user.id);
            if (!known) {
              setSession(current);
              setIsAdmin(true);
              setIsLoading(false);
            }
            return;
          }
          if (known) return;
        }

        await wait(RESTORE_RETRY_MS);
      }
    };
    void restoreSession();

    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'SIGNED_OUT') {
        clearAuth();
      } else if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        setSession(next);
      }
    });

    return () => {
      restoreCancelledRef.current = true;
      sub.subscription.unsubscribe();
    };
  }, [clearAuth]);

  /** Desiste de recuperar a sessão salva e mostra a tela de login. */
  const skipRestore = useCallback(() => {
    restoreCancelledRef.current = true;
    setIsLoading(false);
  }, []);

  const login = async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error && isAuthRetryableFetchError(error)) {
      return { success: false, error: 'Sem resposta do servidor. Tente novamente em instantes.' };
    }
    if (error || !data.session) {
      return { success: false, error: 'Email ou senha incorretos.' };
    }
    const result = await checkIsAdmin(data.session);
    if (result === 'unknown') {
      return { success: false, error: 'Sem resposta do servidor. Tente novamente em instantes.' };
    }
    if (result === 'not-admin') {
      await supabase.auth.signOut({ scope: 'local' });
      return { success: false, error: 'Este usuário não tem permissão de administrador.' };
    }
    writeKnownAdmin(data.session.user.id);
    setSession(data.session);
    setIsAdmin(true);
    return { success: true };
  };

  const logout = async () => {
    await supabase.auth.signOut();
    clearAuth();
  };

  const email = session?.user?.email || '';
  const isAuthenticated = !!session && isAdmin;

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated,
        isLoading,
        user: isAuthenticated ? { username: email.split('@')[0] || 'admin', email } : null,
        login,
        logout,
        skipRestore,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
