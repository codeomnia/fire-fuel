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
              Не заданы переменные <b>VITE_SUPABASE_URL</b> и <b>VITE_SUPABASE_ANON_KEY</b>. Добавьте их в
              Netlify (Site configuration → Environment variables) и запустите новую сборку.
            </p>
          )}
          {error && <pre className="text-xs bg-gray-100 rounded-lg p-3 overflow-auto">{error.message}</pre>}
          <button className="btn-primary w-full" onClick={() => location.reload()}>Обновить</button>
        </div>
      </div>
    )
  }
}
