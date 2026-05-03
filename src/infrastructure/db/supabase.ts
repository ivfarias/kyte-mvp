import { createClient } from '@supabase/supabase-js';
import { config } from '../../shared/config/config.js';

export const supabaseAdmin = createClient(
  config.supabase.url as string,
  config.supabase.serviceRoleKey as string,
);
