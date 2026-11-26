import { Component, type ReactNode } from 'react'
import { isSupabaseConfigured } from '@/lib/supabase'

export default class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    const { error } = this.state
    if (!error && isSupabaseConfigured) return this.props.children
    return (
      <div className="min-h-screen grid place-items-center p-6">
        <div className="card max-w-md w-full space-y-3">
          <h1 className="text-xl font-extrabold">Не удалось запустить приложение</h1>
          {!isSupabaseConfigured && (
            <p className="text-gray-600">
              Сборка прошла без переменных <b>VITE_SUPABASE_URL</b> и <b>VITE_SUPABASE_ANON_KEY</b>. Добавьте их
              в настройках хостинга (Cloudflare: Settings → Variables and Secrets, раздел для сборки) и запустите
              новую сборку.
            </p>
          )}
          {!isSupabaseConfigured && (
            <ul className="text-sm bg-gray-100 rounded-lg p-3 space-y-1">
              <li>VITE_SUPABASE_URL: {import.meta.env.VITE_SUPABASE_URL ? 'в сборке есть' : 'в сборке НЕТ'}</li>
              <li>VITE_SUPABASE_ANON_KEY: {import.meta.env.VITE_SUPABASE_ANON_KEY ? 'в сборке есть' : 'в сборке НЕТ'}</li>
            </ul>
          )}
          {error && <pre className="text-xs bg-gray-100 rounded-lg p-3 overflow-auto">{error.message}</pre>}
          <button className="btn-primary w-full" onClick={() => location.reload()}>Обновить</button>
        </div>
      </div>
    )
  }
}
