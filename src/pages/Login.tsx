import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Eye, EyeOff, Lock, User, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import BlueBackground from '@/components/BlueBackground';
import AuthLoadingScreen from '@/components/AuthLoadingScreen';
import { useAuth } from '@/contexts/AuthContext';
import logo from '@/assets/logo-pcon-grande.png';

const Login = () => {
  const navigate = useNavigate();
  const { login, isAuthenticated, isLoading: authLoading } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (isAuthenticated) {
      navigate('/dashboard');
    }
  }, [isAuthenticated, navigate]);

  if (isAuthenticated || authLoading) return <AuthLoadingScreen />;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    if (!username || !password) {
      toast.error('Por favor, preencha todos os campos.');
      setIsLoading(false);
      return;
    }

    const result = await login(username, password);

    if (result.success) {
      toast.success('Login realizado com sucesso!');
      navigate('/dashboard');
    } else {
      toast.error(result.error || 'Email ou senha incorretos.');
    }

    setIsLoading(false);
  };

  return (
    <div className="min-h-[100dvh] overflow-hidden flex items-center justify-center p-4 relative">
      <BlueBackground />
      
      <motion.div
        className="w-full max-w-sm sm:max-w-md relative z-10"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: 'easeOut' }}>
        
        {/* Logo */}
        <motion.div 
          className="flex justify-center"
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.1, duration: 0.4 }}>
          
          <img 
            src={logo} 
            alt="P-CON" 
            className="w-full max-w-[15rem] sm:max-w-[18rem] h-auto drop-shadow-[0_12px_36px_hsl(var(--primary)/0.35)] brightness-0 invert opacity-90 -mt-8 -mb-14"
            style={{ clipPath: 'inset(25% 0 38% 0)' }}
          />
        </motion.div>

        {/* Title */}
        <motion.div
          className="text-center mb-8"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15, duration: 0.4 }}>
          
          <h1 className="font-heading text-2xl sm:text-3xl font-bold text-foreground mb-2">
            P-CON Assinaturas
          </h1>
          <p className="text-sm sm:text-base text-gray-neutral">
            Sistema de Gestão de Assinaturas
          </p>
        </motion.div>

        {/* Login Card */}
        <motion.div
          className="glass-card p-6 sm:p-8"
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15, duration: 0.4 }}>
          
          <h2 className="font-heading text-lg sm:text-xl font-semibold text-foreground mb-6">
            Entrar no Sistema
          </h2>
          
          <form onSubmit={handleLogin} className="space-y-5">
            <div className="space-y-2">
              <label className="text-sm font-medium text-foreground/80">Email</label>
              <div className="relative group">
                <User className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground group-focus-within:text-primary transition-colors duration-200" />
                <Input
                  type="email"
                  autoComplete="username"
                  placeholder="Digite seu email"
                  value={username}
                  onChange={(e) => setUsername(e.target.value.trim())}
                  className="pl-12 bg-secondary/50 border-border/50 focus:border-primary/60 focus:ring-2 focus:ring-primary/20 h-12 rounded-xl transition-all duration-200" />
                
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-foreground/80">Senha</label>
              <div className="relative group">
                <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground group-focus-within:text-primary transition-colors duration-200" />
                <Input
                  type={showPassword ? 'text' : 'password'}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pl-12 pr-12 bg-secondary/50 border-border/50 focus:border-primary/60 focus:ring-2 focus:ring-primary/20 h-12 rounded-xl transition-all duration-200"
                  autoComplete="current-password" />
                
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors">
                  
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            <motion.div
              whileHover={{ scale: 1.01 }}
              whileTap={{ scale: 0.99 }}
              className="pt-2">
              
              <Button
                type="submit"
                className="w-full h-12 btn-blue text-base font-semibold"
                disabled={isLoading}>
                
                {isLoading ?
                'Entrando...' :

                <span className="flex items-center justify-center gap-2">
                    Entrar
                    <ArrowRight className="h-5 w-5" />
                  </span>
                }
              </Button>
            </motion.div>
          </form>
        </motion.div>

        






        
      </motion.div>
    </div>);

};

export default Login;