import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';

const SLOW_AFTER_MS = 8_000;

/** Exibida enquanto a sessão salva é recuperada, no lugar de uma tela vazia. */
const AuthLoadingScreen = () => {
  const { isLoading, skipRestore } = useAuth();
  const [isSlow, setIsSlow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center gap-4 p-4 text-center" role="status">
      <div className="h-10 w-10 rounded-full border-2 border-primary border-t-transparent animate-spin" />
      <p className="text-sm text-muted-foreground">Carregando seu painel...</p>
      {isSlow && isLoading && (
        <>
          <p className="text-sm text-muted-foreground max-w-xs">
            O servidor está demorando para responder. Você continua logado e estamos tentando de novo.
          </p>
          <Button variant="outline" size="sm" onClick={skipRestore}>
            Ir para a tela de login
          </Button>
        </>
      )}
    </div>
  );
};

export default AuthLoadingScreen;
