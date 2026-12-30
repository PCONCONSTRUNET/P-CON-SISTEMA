import { cn } from '@/lib/utils';
import logo from '@/assets/logo-pcon-branca.webp';

/** Logo branca, já recortada e otimizada. Defina o tamanho pela altura (ex.: h-9). */
const BrandLogo = ({ className }: { className?: string }) => (
  <img src={logo} alt="P-CON CONSTRUNET" width={640} height={247} className={cn('w-auto select-none', className)} draggable={false} />
);

export default BrandLogo;
