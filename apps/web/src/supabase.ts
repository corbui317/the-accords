import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const configured = Boolean(url && publishableKey);

// Only the public URL and publishable key ever reach the browser (see README).
export const supabase = createClient(url ?? 'http://localhost', publishableKey ?? 'missing');
