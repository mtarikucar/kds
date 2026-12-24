import type { HourlyData } from '../../api/enhancedReportsApi';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
import { useDateTimeFormat } from '../../hooks/useLocale';
import Bars from './Bars';

/** Sales hour by hour, from the first hour that sold to the last. */
export default function HourBars({ hours, className, amounts = false }: { hours: HourlyData[]; className?: string; amounts?: boolean }) {
  const formatCurrency = useFormatCurrency();
  const hourFormat = useDateTimeFormat({ hour: 'numeric' });
  const sold = hours.filter((h) => h.totalSales > 0);
  if (sold.length < 2) return null;

  const first = sold[0].hour;
  const last = sold[sold.length - 1].hour;
  return (
    <Bars
      className={className}
      bars={hours
        .filter((h) => h.hour >= first && h.hour <= last)
        .map((h) => {
          const label = hourFormat.format(new Date(2000, 0, 1, h.hour));
          const amount = formatCurrency(h.totalSales);
          return { key: String(h.hour), value: h.totalSales, label, title: `${label}: ${amount}`, amount: amounts ? amount : undefined };
        })}
    />
  );
}
