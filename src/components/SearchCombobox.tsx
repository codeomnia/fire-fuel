import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { Search, X } from 'lucide-react'
import { normalizePlate } from '@/lib/vehicleCard'

export type ComboOption = {
  value: string
  label: string
  sublabel?: string
}

type Props = {
  /** Текст в поле ввода */
  value: string
  /** Любое изменение текста (ввод, очистка) */
  onChange: (text: string) => void
  /** Выбор пункта из выпадающего списка */
  onSelect: (option: ComboOption) => void
  options: ComboOption[]
  placeholder?: string
  ariaLabel?: string
  emptyText?: string
  /** Сколько пунктов показывать за раз (остальные — через уточнение запроса) */
  maxItems?: number
  clearable?: boolean
  wrapperClassName?: string
  inputClassName?: string
}

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Подсветка совпавшей части названия (пробелы в запросе игнорируются) */
function MatchText({ text, query }: { text: string; query: string }) {
  const q = query.trim()
  if (!q) return <>{text}</>
  const chars = q.replace(/\s+/g, '').split('')
  if (chars.length === 0) return <>{text}</>
  let re: RegExp
  try {
    re = new RegExp(`(${chars.map(escapeRegExp).join('\\s*')})`, 'ig')
  } catch {
    return <>{text}</>
  }
  const parts = text.split(re)
  if (parts.length <= 1) return <>{text}</>
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <mark key={i} className="rounded bg-amber-200/70 px-0.5 text-inherit dark:bg-amber-400/25">
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  )
}

export default function SearchCombobox({
  value,
  onChange,
  onSelect,
  options,
  placeholder,
  ariaLabel,
  emptyText = 'Ничего не найдено',
  maxItems = 60,
  clearable = true,
  wrapperClassName = '',
  inputClassName = '',
}: Props) {
  const [open, setOpen] = useState(false)
  // Набран ли текст вручную: при простом фокусе показываем весь список,
  // при вводе — фильтруем по запросу.
  const [typed, setTyped] = useState(false)
  const [highlight, setHighlight] = useState(-1)

  const wrapperRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listId = useId()

  const q = normalizePlate(value)

  const filtered = useMemo(() => {
    if (!typed || !q) return options
    return options.filter(
      (o) =>
        normalizePlate(o.label).includes(q) ||
        normalizePlate(o.sublabel ?? '').includes(q),
    )
  }, [options, q, typed])

  const visible = useMemo(() => filtered.slice(0, maxItems), [filtered, maxItems])

  useEffect(() => {
    setHighlight(-1)
  }, [value, open])

  // Клик вне компонента закрывает список
  useEffect(() => {
    if (!open) return
    const onDocDown = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onDocDown)
    return () => document.removeEventListener('mousedown', onDocDown)
  }, [open])

  const choose = (option: ComboOption) => {
    onSelect(option)
    setOpen(false)
    setTyped(false)
    setHighlight(-1)
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!open) {
        setOpen(true)
        setTyped(false)
        return
      }
      if (visible.length === 0) return
      setHighlight((h) => (h + 1) % visible.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) {
        setOpen(true)
        setTyped(false)
        return
      }
      if (visible.length === 0) return
      setHighlight((h) => (h <= 0 ? visible.length - 1 : h - 1))
    } else if (e.key === 'Enter') {
      if (!open) return
      let target: ComboOption | undefined
      if (highlight >= 0 && visible[highlight]) {
        target = visible[highlight]
      } else if (q) {
        target =
          visible.find((o) => normalizePlate(o.label) === q) ??
          (typed && visible.length === 1 ? visible[0] : undefined)
      } else if (visible.length === 1) {
        target = visible[0]
      }
      if (target) {
        e.preventDefault()
        choose(target)
      }
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault()
        setOpen(false)
      }
    } else if (e.key === 'Tab') {
      setOpen(false)
    }
  }

  return (
    <div ref={wrapperRef} className={`relative ${wrapperClassName}`}>
      <Search
        size={16}
        className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-gray-400 dark:text-[#9b8c86]"
        aria-hidden="true"
      />
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        autoComplete="off"
        spellCheck={false}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={
          open && highlight >= 0 && visible[highlight] ? `${listId}-${highlight}` : undefined
        }
        className={`input pl-9 pr-9 ${inputClassName}`}
        placeholder={placeholder}
        value={value}
        onChange={(e) => {
          setTyped(true)
          setOpen(true)
          onChange(e.target.value)
        }}
        onFocus={(e) => {
          setOpen(true)
          setTyped(false)
          e.currentTarget.select()
        }}
        onClick={() => setOpen(true)}
        onKeyDown={handleKeyDown}
      />
      {clearable && value && (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Очистить"
          className="absolute right-2 top-1/2 z-10 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-[#332c29] dark:hover:text-[#d6cbc6]"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            onChange('')
            setTyped(false)
            setOpen(true)
            inputRef.current?.focus()
          }}
        >
          <X size={14} />
        </button>
      )}

      {open && (
        <div
          id={listId}
          role="listbox"
          aria-label={ariaLabel}
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-72 overflow-y-auto rounded-xl border border-gray-200 bg-white p-1 shadow-xl dark:border-[#3d342f] dark:bg-[#241f1c]"
        >
          {visible.length === 0 ? (
            <div className="px-3 py-3 text-sm text-gray-500 dark:text-[#b3a49e]">{emptyText}</div>
          ) : (
            visible.map((o, i) => (
              <button
                key={o.value || `__opt_${i}`}
                id={`${listId}-${i}`}
                type="button"
                role="option"
                aria-selected={i === highlight}
                className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left transition ${
                  i === highlight
                    ? 'bg-primary-50 dark:bg-[#351615]'
                    : 'hover:bg-gray-50 dark:hover:bg-[#2f2925]'
                }`}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setHighlight(i)}
                onClick={() => choose(o)}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-gray-800 dark:text-[#f1e9e5]">
                    <MatchText text={o.label} query={typed ? value : ''} />
                  </span>
                  {o.sublabel && (
                    <span className="block truncate text-[11px] text-gray-500 dark:text-[#b3a49e]">
                      {o.sublabel}
                    </span>
                  )}
                </span>
              </button>
            ))
          )}
          {filtered.length > visible.length && (
            <div className="px-3 py-2 text-center text-[11px] text-gray-400 dark:text-[#9b8c86]">
              Показаны первые {visible.length} из {filtered.length} — уточните запрос
            </div>
          )}
        </div>
      )}
    </div>
  )
}
