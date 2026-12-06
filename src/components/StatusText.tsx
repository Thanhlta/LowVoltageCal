import { CheckStatus } from '../types/electrical';

interface StatusTextProps {
  status: CheckStatus;
  compact?: boolean;
}

export function StatusText({ status, compact = false }: StatusTextProps) {
  if (status === 'PASS') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap shrink-0">
        <span aria-hidden="true">●</span>
        {!compact && <span>Đạt</span>}
      </span>
    );
  }
  if (status === 'WARNING') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap shrink-0">
        <span aria-hidden="true">▲</span>
        {!compact && <span>Cảnh báo</span>}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 whitespace-nowrap shrink-0">
      <span aria-hidden="true">✖</span>
      {!compact && <span>Không đạt</span>}
    </span>
  );
}
