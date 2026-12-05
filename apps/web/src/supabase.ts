import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const configured = Boolean(url && anonKey);

// Only the public URL and anon key ever reach the browser (see README).
export const supabase = createClient(url ?? 'http://localhost', anonKey ?? 'missing');
