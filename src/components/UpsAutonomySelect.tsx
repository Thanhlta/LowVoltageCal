import { useState } from 'react';
import { UPS_AUTONOMY_OPTIONS } from '../data/standards';

/** Nhãn thời gian lưu điện: 90 → "1h30", 30 → "30 phút" */
export function autonomyLabel(min: number): string {
  if (min < 60) return `${min} phút`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h} giờ`;
}

interface Props {
  value: number;
  onChange: (minutes: number) => void;
  className?: string;
}

/** Chọn thời gian lưu điện UPS: danh sách chuẩn 5 phút – 8 giờ, hoặc nhập tay (5–480 phút) */
export function UpsAutonomySelect({ value, onChange, className = '' }: Props) {
  const inList = UPS_AUTONOMY_OPTIONS.includes(value);
  const [custom, setCustom] = useState(!inList);
  const showInput = custom || !inList;
  return (
    <div className={`flex gap-1 ${className}`}>
      <select
        value={showInput ? 'CUSTOM' : value}
        onChange={(e) => {
          if (e.target.value === 'CUSTOM') {
            setCustom(true);
            return;
          }
          setCustom(false);
          onChange(Number(e.target.value));
        }}
        className="min-w-0 flex-1 px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
        aria-label="Thời gian lưu điện UPS"
      >
        {UPS_AUTONOMY_OPTIONS.map((m) => (
          <option key={m} value={m}>
            {autonomyLabel(m)}
          </option>
        ))}
        <option value="CUSTOM">Nhập tay…</option>
      </select>
      {showInput && (
        <input
          type="number"
          min={5}
          max={480}
          step={5}
          value={value}
          onChange={(e) => {
            const v = Math.round(Number(e.target.value));
            if (Number.isFinite(v) && v >= 5 && v <= 480) onChange(v);
          }}
          className="w-16 px-1.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
          title="Phút (5–480)"
          aria-label="Số phút lưu điện"
        />
      )}
    </div>
  );
}
