export function ListmonkBrand({ compact = false }: { readonly compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <svg
        width="24"
        height="24"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <circle
          cx="12"
          cy="12"
          r="8.4"
          stroke="var(--lm-primary)"
          strokeWidth="4.4"
        />
      </svg>
      {!compact && (
        <span
          className="text-[1.15rem] font-bold tracking-[-0.03em]"
          style={{ color: 'var(--lm-fg)' }}
        >
          listmonk
        </span>
      )}
    </div>
  );
}
