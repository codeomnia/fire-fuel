{balanceItems.map((b, idx) => {
  const total = b.info.diesel + b.info.petrol
  const pct = b.capacity > 0 ? fillOf(total, b.capacity) : null
  const low = pct !== null && pct < 15
  const dieselPct = b.capacity > 0 ? fillOf(b.info.diesel, b.capacity / 2) : null
  const petrolPct = b.capacity > 0 ? fillOf(b.info.petrol, b.capacity / 2) : null

  return (
    <div
      key={b.id}
      className="stats-op-row animate-slideUp"
      style={{ animationDelay: `${idx * 30}ms` }}
    >
      <span
        className="stats-icon-sm shrink-0"
        style={{ color: USED_COLOR, background: `${USED_COLOR}18` }}
      >
        <Fuel size={15} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-sm font-bold">{b.label}</span>
          {low && (
            <AlertTriangle
              size={12}
              className="shrink-0 text-amber-500"
              aria-label="Низкий остаток"
            />
          )}
        </div>
        <div className="truncate text-[11px] text-gray-400">{b.sub}</div>
      </div>

      {/* ДТ — остаток крупно */}
      <div className="flex shrink-0 flex-col items-end gap-0.5 min-w-[80px]">
        <div className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-wide text-gray-400">
          <i className="h-1.5 w-1.5 rounded-full" style={{ background: DIESEL_COLOR }} />
          ДТ
        </div>
        <div
          className="text-2xl font-extrabold leading-none tabular-nums"
          style={{ color: DIESEL_COLOR }}
          title={`Остаток ДТ: ${num(b.info.diesel)} л`}
        >
          {num(b.info.diesel)}
          <span className="ml-0.5 text-[10px] font-semibold text-gray-400">л</span>
        </div>
        {dieselPct !== null && (
          <div className="flex items-center gap-1.5 w-full">
            <div className="flex-1 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-[#332c29]">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${dieselPct}%`,
                  background: dieselPct < 15 ? '#f59e0b' : DIESEL_COLOR,
                }}
              />
            </div>
            <span className="text-[9px] font-bold tabular-nums text-gray-500">
              {Math.round(dieselPct)}%
            </span>
          </div>
        )}
        <div className="text-[10px] text-gray-400 tabular-nums">
          расход {num(b.used.diesel)} л
        </div>
      </div>

      {/* Бензин — остаток крупно */}
      <div className="flex shrink-0 flex-col items-end gap-0.5 min-w-[80px]">
        <div className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-wide text-gray-400">
          <i className="h-1.5 w-1.5 rounded-full" style={{ background: PETROL_COLOR }} />
          Бензин
        </div>
        <div
          className="text-2xl font-extrabold leading-none tabular-nums"
          style={{ color: PETROL_COLOR }}
          title={`Остаток бензина: ${num(b.info.petrol)} л`}
        >
          {num(b.info.petrol)}
          <span className="ml-0.5 text-[10px] font-semibold text-gray-400">л</span>
        </div>
        {petrolPct !== null && (
          <div className="flex items-center gap-1.5 w-full">
            <div className="flex-1 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-[#332c29]">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${petrolPct}%`,
                  background: petrolPct < 15 ? '#f59e0b' : PETROL_COLOR,
                }}
              />
            </div>
            <span className="text-[9px] font-bold tabular-nums text-gray-500">
              {Math.round(petrolPct)}%
            </span>
          </div>
        )}
        <div className="text-[10px] text-gray-400 tabular-nums">
          расход {num(b.used.petrol)} л
        </div>
      </div>
    </div>
  )
})}
