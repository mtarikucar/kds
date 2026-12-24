import React from 'react';
import { Card, CardContent } from './Card';
import Skeleton from './Skeleton';

interface StatCardProps {
  title: string;
  value: string | number;
  icon: React.ComponentType<{ className?: string }>;
  trend?: { value: number; isPositive: boolean };
  trendLabel?: string;
  isLoading?: boolean;
}

// Shared KPI stat card (promoted from ReportsPage's page-local version so the
// dashboard and reports render identical stat tiles).
const StatCard = ({ title, value, icon: Icon, trend, trendLabel, isLoading }: StatCardProps) => (
  <Card>
    <CardContent className="pt-6">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="mb-1 text-sm font-semibold text-slate-900">{title}</p>
          {isLoading ? (
            <Skeleton className="h-8 w-24" />
          ) : (
            <p className="font-heading text-3xl font-extrabold leading-none tabular-nums tracking-tight text-slate-900 2xl:text-4xl">{value}</p>
          )}
          {!isLoading && trend && (
            <p className={`mt-2 text-xs font-medium ${trend.isPositive ? 'text-green-700' : 'text-red-600'}`}>
              {trend.isPositive ? '↑' : '↓'} %{trend.value}
              {trendLabel ? ` ${trendLabel}` : ''}
            </p>
          )}
        </div>
        <Icon className="h-5 w-5 shrink-0 text-slate-400" />
      </div>
    </CardContent>
  </Card>
);

export { StatCard };
export default StatCard;
