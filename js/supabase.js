import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

// In tests wordt window.__SUPABASE_MOCK__ gezet; anders de echte client (vendor/supabase.js).
const mock = window.__SUPABASE_MOCK__;
export const configured = Boolean(mock || (SUPABASE_URL && SUPABASE_KEY));
export const sb = mock || (configured ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null);
