import { createClient } from '@supabase/supabase-js'

// Приводим значения из переменных окружения к рабочему виду:
// убираем кавычки/пробелы, добавляем https://, отрезаем /rest/v1 и хвостовой слэш.
const clean = (v?: string) => (v ?? '').trim().replace(/^["']|["']$/g, '')

function normalizeUrl(raw?: string) {
  let u = clean(raw)
  if (!u) return ''
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`
  return u.replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '')
}

const supabaseUrl = normalizeUrl(import.meta.env.VITE_SUPABASE_URL)
const supabaseAnonKey = clean(import.meta.env.VITE_SUPABASE_ANON_KEY)

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey)

if (!isSupabaseConfigured) {
  console.warn('VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY не заданы (Netlify: Environment variables).')
}

export const supabase = createClient(
  supabaseUrl || 'http://localhost:54321',
  supabaseAnonKey || 'public-anon-key'
)
