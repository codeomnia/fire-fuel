import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '@/hooks/useAuth'
import { Truck, ClipboardList, BookOpen, LogOut, Flame, BarChart3, CalendarDays, Moon, Sun, HelpCircle } from 'lucide-react'

const navItems = [
  { to: '/trip', label: 'Выезд', icon: ClipboardList },
  { to: '/trips', label: 'Журнал', icon: BookOpen },
  { to: '/vehicles', label: 'Техника', icon: Truck },
  { to: '/monthly', label: 'Месячный учёт', icon: CalendarDays },
]

const ROLE_LABELS: Record<string, string> = {
  admin: 'Администратор',
  upo_chief: 'Начальник УПО',
  chief: 'Начальник части',
  deputy: 'Зам. начальника части',
  driver: 'Сотрудник',
}

export default function Layout() {
  const { profile, profileError, signOut, canViewStats } = useAuth()
  const navigate = useNavigate()

  const handleSignOut = async () => {
    await signOut()
    navigate('/login')
  }

  const roleLabel = ROLE_LABELS[profile?.role ?? ''] ?? 'Сотрудник'
  const items = canViewStats ? [...navItems, { to: '/stats', label: 'Сводка', icon: BarChart3 }] : navItems

  return (
    <div className="min-h-screen flex flex-col">
      <header
        className="app-header sticky top-0 z-40 bg-gradient-to-r from-[#7a1524] to-[#b8272f] text-white shadow-soft no-print"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="w-full max-w-[1920px] mx-auto px-4 lg:px-6 xl:px-8 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 max-w-[320px]">
            <div className="w-10 h-10 shrink-0 rounded-xl bg-white text-primary-600 grid place-items-center shadow-soft">
              <Flame size={22} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-extrabold leading-tight truncate">
                <span className="sm:hidden">Учёт топлива</span>
                <span className="hidden sm:inline">Учёт расхода топлива</span>
              </div>
              <div className="text-xs font-medium text-white/85 truncate">
                {profile?.full_name || 'Пользователь'} · {roleLabel}
              </div>
              {profile?.unit?.name && (
                <div className="text-[11px] text-white/75 truncate">{profile.unit.name}</div>
              )}
            </div>
          </div>

          <nav className="hidden lg:flex items-center gap-1 bg-white/15 rounded-xl p-1">
            {items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold transition whitespace-nowrap ${
                    isActive ? 'bg-white text-[#8a1c2b]' : 'text-white/80 hover:text-white'
                  }`
                }
              >
                <item.icon size={17} />
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <Link
              to="/help"
              className="w-10 h-10 sm:w-11 sm:h-11 shrink-0 grid place-items-center rounded-xl bg-white/15 hover:bg-white/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80 transition"
              aria-label="Инструкция по работе с приложением"
              title="Инструкция"
            >
              <HelpCircle size={20} />
            </Link>

            <button
              onClick={() => {
                const isDark = document.documentElement.classList.toggle('dark')
                localStorage.setItem('theme', isDark ? 'dark' : 'light')
                document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isDark ? '#12100f' : '#8a1c2b')
              }}
              className="w-10 h-10 sm:w-11 sm:h-11 shrink-0 grid place-items-center rounded-xl bg-white/15 hover:bg-white/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80 transition"
              aria-label="Сменить тему"
              title="Светлая / тёмная тема"
            >
              <Sun size={20} className="dark:hidden" />
              <Moon size={20} className="hidden dark:block" />
            </button>

            <button
              onClick={handleSignOut}
              className="w-10 h-10 sm:w-11 sm:h-11 shrink-0 grid place-items-center rounded-xl bg-white/15 hover:bg-white/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80 transition"
              aria-label="Выйти"
              title="Выйти"
            >
              <LogOut size={20} />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1920px] mx-auto px-4 lg:px-6 xl:px-8 pt-5 pb-28 lg:pb-8">
        {!profile && (
          <div className="card mb-4 border-primary-200 bg-primary-50 text-primary-800">
            <b>Профиль пользователя не загружен.</b> Выйдите и войдите снова.
            {profileError && <div className="text-xs mt-2 break-words">Причина: {profileError}</div>}
          </div>
        )}
        <Outlet />
      </main>

      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-[#171311]/95 backdrop-blur border-t border-gray-200 dark:border-[#3d342f] no-print"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="grid max-w-md mx-auto" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `flex flex-col items-center justify-start gap-1 pt-2 pb-1.5 text-[10px] min-[380px]:text-[11px] font-bold leading-[1.15] transition rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-400 ${
                  isActive
                    ? 'text-primary-700 dark:text-primary-300'
                    : 'text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-slate-200'
                }`
              }
            >
              <span className="grid place-items-center w-10 h-6 rounded-full bg-transparent nav-icon-pill">
                <item.icon size={22} />
              </span>
              <span className="flex items-center justify-center min-h-[24px] px-0.5 text-center">
                {item.label}
              </span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}
