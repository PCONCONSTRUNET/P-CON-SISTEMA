import { createContext, useContext, useEffect, useState, ReactNode, useCallback } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';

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
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Chave antiga do login falso — removida para não sobrar lixo no navegador
const LEGACY_AUTH_KEY = 'pcon_auth';

async function checkIsAdmin(): Promise<boolean> {
  const { data, error } = await (supabase as any).rpc('is_admin');
  if (error) {
    console.error('[auth] Falha ao verificar admin:', error.message);
    return false;
  }
  return data === true;
}

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const applySession = useCallback(async (next: Session | null) => {
    setSession(next);
    if (!next) {
      setIsAdmin(false);
      return;
    }
    const ok = await checkIsAdmin();
    setIsAdmin(ok);
    if (!ok) {
      // Usuário autenticado mas não é admin: encerra a sessão
      await supabase.auth.signOut();
      setSession(null);
    }
  }, []);

  useEffect(() => {
    try { localStorage.removeItem(LEGACY_AUTH_KEY); } catch { /* ignore */ }

    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      await applySession(data.session);
      if (active) setIsLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'SIGNED_OUT') {
        setSession(null);
        setIsAdmin(false);
      } else if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        setSession(next);
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [applySession]);

  const login = async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error || !data.session) {
      return { success: false, error: 'Email ou senha incorretos.' };
    }
    const ok = await checkIsAdmin();
    if (!ok) {
      await supabase.auth.signOut();
      return { success: false, error: 'Este usuário não tem permissão de administrador.' };
    }
    setSession(data.session);
    setIsAdmin(true);
    return { success: true };
  };

  const logout = async () => {
    await supabase.auth.signOut();
    setSession(null);
    setIsAdmin(false);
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
