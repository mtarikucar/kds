interface Props {
  brands: { id: string; name: string; color: string | null }[];
  className?: string;
}

/** Small coloured tag(s) naming the virtual brand(s) of an order. */
export default function BrandBadge({ brands, className = '' }: Props) {
  if (brands.length === 0) return null;
  return (
    <span className={`inline-flex flex-wrap gap-1 ${className}`}>
      {brands.map((b) => (
        <span
          key={b.id}
          className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700"
        >
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: b.color ?? '#64748b' }}
            aria-hidden
          />
          {b.name}
        </span>
      ))}
    </span>
  );
}
