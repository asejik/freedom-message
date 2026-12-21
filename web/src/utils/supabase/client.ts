import { createBrowserClient } from '@supabase/ssr'
import type { Database } from '@/types/database'
import { guardedFetch } from '@/lib/live-write-guard'

export function createClient() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { global: { fetch: guardedFetch } }
  )
}
