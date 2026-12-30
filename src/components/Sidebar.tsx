import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { 
  LayoutDashboard, 
  Users, 
  CreditCard, 
  Receipt, 
  FileText, 
  Bell,
  LogOut,
  Menu,
  X,
  FileSignature,
  Gift,
  Ticket,
  BellRing,
  BarChart3,
  Wallet2,
  Mail,
  Building2,
  Send,
  Wallet,
  Link2,
  StickyNote,
} from 'lucide-react';
import { startTransition, useEffect, useRef, MouseEvent } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useAdminNotifications } from '@/hooks/useAdminNotifications';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import BrandLogo from '@/components/BrandLogo';
import WhatsAppIcon from '@/components/WhatsAppIcon';
import { preloadAdminRoute } from '@/routes/adminRoutes';

const navItems = [
  { icon: LayoutDashboard, label: 'Dashboard', path: '/dashboard' },
  { icon: BarChart3, label: 'Financeiro', path: '/financial' },
  { icon: Wallet2, label: 'Gastos', path: '/expenses' },
  { icon: StickyNote, label: 'Meus Lembretes', path: '/meus-lembretes' },
  { icon: Users, label: 'Clientes', path: '/clients' },
  { icon: CreditCard, label: 'Assinaturas', path: '/subscriptions' },
  { icon: Receipt, label: 'Pagamentos', path: '/payments' },
  { icon: Link2, label: 'Links Pagamento', path: '/links-pagamento' },
  { icon: FileSignature, label: 'Contratos', path: '/contracts' },
  { icon: FileText, label: 'Notas Fiscais', path: '/invoices' },
  { icon: WhatsAppIcon, label: 'WhatsApp', path: '/whatsapp' },
  { icon: BellRing, label: 'Lembretes', path: '/whatsapp/lembretes' },
  { icon: Send, label: 'Disparos', path: '/whatsapp/disparo' },
  { icon: Mail, label: 'Email', path: '/email' },
  { icon: Ticket, label: 'Cupons', path: '/coupons' },
  { icon: Gift, label: 'Indicações', path: '/referrals' },
  { icon: Building2, label: 'EFI Bank', path: '/efi-settings' },
  { icon: Wallet, label: 'Mercado Pago', path: '/mercado-pago-settings' },
];

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

const Sidebar = ({ isOpen, onClose }: SidebarProps) => {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { unreadCount } = useAdminNotifications();
  const navRef = useRef<HTMLElement>(null);

  // Mantém o item da página atual visível no menu
  useEffect(() => {
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
  }, [location.pathname]);

  const handleLogout = () => {
    logout();
    toast.success('Logout realizado com sucesso!');
    navigate('/');
  };

  const handleNavClick = () => {
    if (window.innerWidth < 1024) {
      onClose();
    }
  };

  const handleSmoothNavigate = (path: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    preloadAdminRoute(path);
    handleNavClick();
    startTransition(() => {
      navigate(path);
    });
  };

  return (
    <>
      {/* Overlay for mobile */}
      {isOpen && (
        <div 
          className="fixed inset-0 bg-background/80 backdrop-blur-sm z-40 lg:hidden"
          onClick={onClose}
        />
      )}
      
      {/* Sidebar */}
      <aside className={cn(
        "fixed left-0 top-0 h-[100dvh] w-64 border-r border-white/10 bg-[#061d3d] lg:bg-[#04152c]/55 z-50 transition-transform duration-300 ease-in-out",
        "lg:translate-x-0",
        isOpen ? "translate-x-0" : "-translate-x-full"
      )}>
        <div className="flex flex-col h-full">
          {/* Logo */}
          <div className="px-5 py-5 lg:px-6 border-b border-white/10 flex items-center justify-between">
            <BrandLogo className="h-9" />
            <button 
              onClick={onClose}
              className="lg:hidden p-2 rounded-lg hover:bg-white/10 transition-colors"
              aria-label="Fechar menu"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Navigation */}
          <nav ref={navRef} className="flex-1 scroll-py-8 p-3 space-y-0.5 overflow-y-auto [mask-image:linear-gradient(to_bottom,#000_calc(100%-28px),transparent)] pb-7">
            {navItems.map((item) => (
              <NavLink
                key={item.path}
                to={item.path}
                end={item.path === '/whatsapp'}
                onMouseEnter={() => preloadAdminRoute(item.path)}
                onFocus={() => preloadAdminRoute(item.path)}
                onClick={handleSmoothNavigate(item.path)}
                className={({ isActive }) =>
                  `nav-item ${isActive ? 'nav-item-active' : ''}`
                }
              >
                <item.icon className="w-5 h-5" />
                <span className="font-medium">{item.label}</span>
              </NavLink>
            ))}

            {/* Notifications with badge */}
            <NavLink
              to="/notifications"
              onMouseEnter={() => preloadAdminRoute('/notifications')}
              onFocus={() => preloadAdminRoute('/notifications')}
              onClick={handleSmoothNavigate('/notifications')}
              className={({ isActive }) =>
                `nav-item relative ${isActive ? 'nav-item-active' : ''}`
              }
            >
              <Bell className="w-5 h-5" />
              <span className="font-medium">Notificações</span>
              {unreadCount > 0 && (
                <span className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[20px] h-5 px-1.5 flex items-center justify-center bg-destructive text-destructive-foreground text-xs font-bold rounded-full">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </NavLink>
          </nav>

          {/* Footer */}
          <div className="p-3 border-t border-white/10">
            <button 
              className="nav-item w-full text-destructive hover:bg-destructive/10"
              onClick={handleLogout}
            >
              <LogOut className="w-5 h-5" />
              <span className="font-medium">Sair</span>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};

// Mobile Header Component
export const MobileHeader = ({ onMenuClick }: { onMenuClick: () => void }) => {
  const { unreadCount } = useAdminNotifications();
  
  return (
    <header className="fixed top-0 left-0 right-0 h-14 bg-[#04172f]/85 backdrop-blur-md border-b border-white/10 z-30 lg:hidden flex items-center justify-between px-4">
      <div className="flex items-center">
        <button 
          onClick={onMenuClick}
          className="p-2 -ml-2 rounded-lg hover:bg-white/10 transition-colors"
          aria-label="Abrir menu"
        >
          <Menu className="w-6 h-6" />
        </button>
        <BrandLogo className="h-6 ml-3" />
      </div>
      
      {unreadCount > 0 && (
        <NavLink 
          to="/notifications" 
          aria-label={`${unreadCount} notificações não lidas`}
          className="relative p-2 rounded-lg hover:bg-secondary/50 transition-colors"
        >
          <Bell className="w-5 h-5" />
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 flex items-center justify-center bg-destructive text-destructive-foreground text-[10px] font-bold rounded-full">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        </NavLink>
      )}
    </header>
  );
};

export default Sidebar;
