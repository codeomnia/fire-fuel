import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useState } from 'react'
import { useAuth } from '@/hooks/useAuth'
import {
  Home,
  CalendarDays,
  ClipboardList,
  Fuel,
  Truck,
  Building2,
  BarChart3,
  Settings,
  LogOut,
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'

import type { LucideIcon } from 'lucide-react'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
}

const NAV_ITEMS: NavItem[] = [
  { to: '/stats', label: 'Главная', icon: Home },
  { to: '/monthly', label: 'Месячный учёт', icon: CalendarDays },
  { to: '/trips', label: 'Выезды', icon: ClipboardList },
  { to: '/refuels', label: 'Заправки', icon: Fuel },
  { to: '/vehicles', label: 'Автомобили', icon: Truck },
  { to: '/units', label: 'Подразделения', icon: Building2 },
  { to: '/reports', label: 'Отчёты', icon: BarChart3 },
  { to: '/settings', label: 'Настройки', icon: Settings },
]

const ROLE_LABELS: Record<string, string> = {
  admin: 'Администратор',
  upo_chief: 'Начальник УПО',
  chief: 'Начальник части',
  deputy: 'Зам. начальника части',
  driver: 'Водитель',
}

export default function DashboardLayout() {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)

  const handleSignOut = async () => {
    await signOut()
    navigate('/login')
  }

  const roleLabel = ROLE_LABELS[profile?.role ?? ''] ?? 'Водитель'
  const fullName = profile?.full_name ?? 'Пользователь'
  const unitName = profile?.unit?.name ?? ''

  const renderNav = (isMobile = false) => (
    <>
      {/* Логотип */}
      <div className="flex items-center gap-3 px-4 py-5 border-b border-white/10">
        <div className="w-10 h-10 shrink-0 rounded-xl bg-gradient-to-br from-orange-500 to-red-600 grid place-items-center shadow-lg">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" className="text-white">
            <path d="M12 2C8 6 6 9 6 13a6 6 0 0012 0c0-4-2-7-6-11z" fill="currentColor" />
          </svg>
        </div>
        {!collapsed && !isMobile && (
          <div className="min-w-0">
            <div className="font-extrabold text-white leading-tight truncate">Fire Fleet</div>
            <div className="text-[11px] text-white/60 truncate">учёт ГСМ</div>
          </div>
        )}
        {isMobile && (
          <div className="min-w-0 flex-1">
            <div className="font-extrabold text-white leading-tight">Fire Fleet</div>
            <div className="text-[11px] text-white/60">учёт ГСМ</div>
          </div>
        )}
        {isMobile && (
          <button onClick={() => setMobileOpen(false)} className="text-white/80 hover:text-white">
            <X size={20} />
          </button>
        )}
      </div>

      {/* Навигация */}
      <nav className="flex-1 px-2 py-4 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={() => isMobile && setMobileOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-semibold transition-all ${
                isActive
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'text-white/70 hover:text-white hover:bg-white/10'
              } ${collapsed && !isMobile ? 'justify-center' : ''}`
            }
            title={collapsed && !isMobile ? item.label : undefined}
          >
            <item.icon size={18} className="shrink-0" />
            {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
          </NavLink>
        ))}
      </nav>

      {/* Статус подключения */}
      {!collapsed || isMobile ? (
        <div className="px-4 py-3 border-t border-white/10">
          <div className="flex items-center gap-2 text-[11px] text-white/60">
            <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
            Онлайн
          </div>
          <div className="text-[10px] text-white/40 mt-1">
            ПМР · {new Date().toLocaleDateString('ru-RU')}
          </div>
        </div>
      ) : (
        <div className="px-2 py-3 border-t border-white/10 flex justify-center">
          <span className="w-2 h-2 rounded-full bg-green-400" />
        </div>
      )}
    </>
  )

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-900">
      {/* Desktop sidebar */}
      <aside
        className={`hidden lg:flex flex-col bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900 text-white transition-all duration-300 ${
          collapsed ? 'w-20' : 'w-64'
        }`}
      >
        {renderNav()}
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="absolute -right-3 top-20 w-6 h-6 rounded-full bg-white border border-slate-200 shadow grid place-items-center text-slate-600 hover:bg-slate-50"
        >
          {collapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
        </button>
      </aside>

      {/* Mobile sidebar */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-64 bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900 text-white flex flex-col shadow-2xl">
            {renderNav(true)}
          </aside>
        </div>
      )}

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar */}
        <header className="h-16 bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between px-4 lg:px-6 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden w-10 h-10 grid place-items-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              <Menu size={20} className="text-slate-600 dark:text-slate-300" />
            </button>
            <div className="min-w-0">
              <div className="font-extrabold text-slate-900 dark:text-white leading-tight truncate">
                Fire Fleet
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {fullName} · {roleLabel}
                {unitName && ` · ${unitName}`}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                document.documentElement.classList.toggle('dark')
                localStorage.setItem('theme', document.documentElement.classList.contains('dark') ? 'dark' : 'light')
              }}
              className="w-10 h-10 grid place-items-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
              aria-label="Сменить тему"
            >
              <svg className="w-5 h-5 dark:hidden" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
              </svg>
              <svg className="w-5 h-5 hidden dark:block" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
              </svg>
            </button>

            <button
              onClick={handleSignOut}
              className="w-10 h-10 grid place-items-center rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 text-red-600 dark:text-red-400"
              aria-label="Выйти"
            >
              <LogOut size={18} />
            </button>
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-y-auto p-4 lg:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
