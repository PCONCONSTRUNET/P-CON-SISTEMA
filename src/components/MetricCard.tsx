import { ReactNode } from 'react';
import { LucideIcon, TrendingUp, TrendingDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';

interface MetricCardProps {
  title: string;
  value: string | number;
  icon: LucideIcon;
  trend?: {
    value: number;
    isPositive: boolean;
  };
  variant?: 'default' | 'success' | 'warning' | 'danger';
  /** Selo ao lado do valor (ex.: variação ou percentual). */
  badge?: ReactNode;
  /** Linha de apoio abaixo do valor. */
  hint?: ReactNode;
  loading?: boolean;
  className?: string;
}

const iconStyles = {
  default: 'text-primary bg-sky-400/15 ring-sky-300/20',
  success: 'text-success bg-success/15 ring-success/20',
  warning: 'text-warning bg-warning/15 ring-warning/20',
  danger: 'text-destructive bg-destructive/20 ring-destructive/25',
};

const MetricCard = ({
  title,
  value,
  icon: Icon,
  trend,
  variant = 'default',
  badge,
  hint,
  loading = false,
  className,
}: MetricCardProps) => (
  <div className={cn('metric-card flex flex-col', className)}>
    <div className="flex items-center gap-2.5">
      <div className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-xl ring-1 ring-inset', iconStyles[variant])}>
        <Icon className="h-[18px] w-[18px]" />
      </div>
      <p className="min-w-0 flex-1 text-[13px] leading-tight text-muted-foreground sm:text-sm">{title}</p>
    </div>

    {loading ? (
      <Skeleton className="mt-4 h-8 w-3/4" />
    ) : (
      <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <p className="metric-value text-lg tabular-nums sm:text-2xl xl:text-[1.7rem]">{value}</p>
        {badge}
      </div>
    )}

    {!loading && hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}

    {!loading && trend && (
      <p className={cn(trend.isPositive ? 'metric-trend-up' : 'metric-trend-down', 'mt-1.5 text-xs sm:text-sm')}>
        {trend.isPositive ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
        <span>{trend.isPositive ? '+' : ''}{trend.value}% este mês</span>
      </p>
    )}
  </div>
);

export default MetricCard;
