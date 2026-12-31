import { createClient, type SupabaseClient } from "@supabase/supabase-js"

export const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? ""
export const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? ""

/** Connexion rangée à part de celle de l'équipe : les deux peuvent être ouvertes dans le même navigateur. */
export const sb: SupabaseClient | null = url && key ? createClient(url, key, { auth: { storageKey: "mon-espace", persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } }) : null
