/** Supabase settings shared by the browser and the server. Both values are public by design. */
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

export function authConfigured(): boolean {
  return SUPABASE_URL.startsWith("https://") && SUPABASE_KEY.length > 0;
}
