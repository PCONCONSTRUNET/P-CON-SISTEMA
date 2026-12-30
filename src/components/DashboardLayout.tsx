import { ReactNode, Suspense, createContext, useContext, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Sidebar, { MobileHeader } from './Sidebar';
import BlueBackground from './BlueBackground';
import { Skeleton } from '@/components/ui/skeleton';
import { preloadAllAdminRoutes } from '@/routes/adminRoutes';
import { usePushNotifications } from '@/hooks/usePushNotifications';

interface DashboardLayoutProps {
  children: ReactNode;
  title: string;
  subtitle?: string;
  headerAction?: ReactNode;
}

const AdminShellContext = createContext(false);

const PageSkeleton = () => (
  <div className="p-4 sm:p-6 lg:p-8" role="status" aria-label="Carregando">
    <Skeleton className="h-9 w-56 rounded-lg" />
    <Skeleton className="mt-3 h-4 w-72 max-w-full" />
    <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4 lg:gap-6">
      {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}
    </div>
    <Skeleton className="mt-6 h-72 rounded-2xl" />
  </div>
);

export const AdminShell = () => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { pathname } = useLocation();

  // Inicializa o OneSignal automaticamente para o admin em qualquer tela autenticada
  usePushNotifications(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      preloadAllAdminRoutes();
    }, 350);
    return () => clearTimeout(timer);
  }, []);

  return (
    <AdminShellContext.Provider value={true}>
      <div className="min-h-screen">
        <BlueBackground still />
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
        <MobileHeader onMenuClick={() => setSidebarOpen(true)} />

        <main className="relative z-10 lg:ml-64 pt-14 lg:pt-0 min-h-screen">
          <Suspense fallback={<PageSkeleton />}>
            <div key={pathname} className="page-enter">
              <Outlet />
            </div>
          </Suspense>
        </main>
      </div>
    </AdminShellContext.Provider>
  );
};

const DashboardLayout = ({ children, title, subtitle, headerAction }: DashboardLayoutProps) => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const insideAdminShell = useContext(AdminShellContext);

  useEffect(() => {
    const previous = document.title;
    document.title = `${title} | P-CON Assinaturas`;
    return () => { document.title = previous; };
  }, [title]);

  const content = (
    <div className="p-4 sm:p-6 lg:p-8">
      <header className="mb-6 lg:mb-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-foreground">{title}</h1>
          {subtitle && (
            <p className="text-sm sm:text-base text-muted-foreground mt-1">{subtitle}</p>
          )}
        </div>
        {headerAction && (
          <div className="flex-shrink-0">{headerAction}</div>
        )}
      </header>

      <div>
        {children}
      </div>
    </div>
  );

  if (insideAdminShell) {
    return content;
  }

  return (
    <div className="min-h-screen">
      <BlueBackground still />
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <MobileHeader onMenuClick={() => setSidebarOpen(true)} />

      <main className="relative z-10 lg:ml-64 pt-14 lg:pt-0 min-h-screen">
        {content}
      </main>
    </div>
  );
};

export default DashboardLayout;
