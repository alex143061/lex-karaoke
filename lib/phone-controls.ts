import type { SupabaseClient } from '@supabase/supabase-js';

/** True when Postgres/PostgREST says a column doesn't exist (migration not applied yet). */
export function missingColumn(error: { code?: string; message?: string } | null | undefined) {
  return Boolean(error && (error.code === '42703' || error.code === 'PGRST204' || /column .* does not exist|schema cache/i.test(error.message || '')));
}

export type SessionControls = {
  supported: boolean;
  guestControls: boolean;
  command: 'play' | 'pause' | 'stop' | null;
  commandAt: string | null;
};
type StoredControls = Omit<SessionControls, 'supported'>;
const defaults: StoredControls = { guestControls: true, command: null, commandAt: null };

/*
 * Where phone commands live:
 * - Preferred: columns on karaoke_sessions, added by supabase/migrations/002_phone_controls.sql.
 * - Until that migration is run: one row per session in the existing search_cache table
 *   (query = "__lex_remote__:<sessionId>", results = the controls as JSON). Real search keys can
 *   never equal that key, and it works across every server instance (e.g. on Vercel).
 */
const fallbackKey = (sessionId: string) => `__lex_remote__:${sessionId}`;

// Remember for a few minutes that the columns are missing, so polls don't keep hitting a failing query.
let columnsMissingUntil = 0;

async function readFallback(supabase: SupabaseClient, sessionId: string): Promise<StoredControls> {
  const { data } = await supabase.from('search_cache').select('results').eq('query', fallbackKey(sessionId)).maybeSingle();
  const stored = data?.results as Partial<StoredControls> | undefined;
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return defaults;
  return {
    guestControls: stored.guestControls !== false,
    command: stored.command === 'play' || stored.command === 'pause' || stored.command === 'stop' ? stored.command : null,
    commandAt: typeof stored.commandAt === 'string' ? stored.commandAt : null,
  };
}

async function writeFallback(supabase: SupabaseClient, sessionId: string, patch: Partial<StoredControls>) {
  const next = { ...(await readFallback(supabase, sessionId)), ...patch };
  const { error } = await supabase.from('search_cache').upsert({ query: fallbackKey(sessionId), results: next, cached_at: new Date().toISOString() });
  return error;
}

/** Saves phone-control changes in whichever store this database supports. */
export async function saveControls(supabase: SupabaseClient, sessionId: string, patch: Partial<StoredControls>) {
  if (Date.now() >= columnsMissingUntil) {
    const columns: Record<string, unknown> = {};
    if ('command' in patch) columns.remote_command = patch.command;
    if ('commandAt' in patch) columns.remote_command_at = patch.commandAt;
    if ('guestControls' in patch) columns.guest_controls = patch.guestControls;
    const { error } = await supabase.from('karaoke_sessions').update(columns).eq('id', sessionId);
    if (!missingColumn(error)) return error;
    columnsMissingUntil = Date.now() + 5 * 60_000;
  }
  return writeFallback(supabase, sessionId, patch);
}

/** Removes the fallback row when a session ends. */
export async function clearControls(supabase: SupabaseClient, sessionId: string) {
  await supabase.from('search_cache').delete().eq('query', fallbackKey(sessionId));
}

/** Loads an open session with its playback state and phone controls. */
export async function loadOpenSession(supabase: SupabaseClient, sessionId: string) {
  if (Date.now() >= columnsMissingUntil) {
    const full = await supabase.from('karaoke_sessions')
      .select('id,playback_state,guest_controls,remote_command,remote_command_at')
      .eq('id', sessionId).is('closed_at', null).maybeSingle();
    if (!missingColumn(full.error)) {
      if (full.error) return { error: full.error.message, session: null };
      if (!full.data) return { error: null, session: null };
      const controls: SessionControls = {
        supported: true,
        guestControls: full.data.guest_controls !== false,
        command: full.data.remote_command ?? null,
        commandAt: full.data.remote_command_at ?? null,
      };
      return { error: null, session: { id: full.data.id as string, playbackState: full.data.playback_state as string, controls } };
    }
    columnsMissingUntil = Date.now() + 5 * 60_000;
  }
  const [basic, stored] = await Promise.all([
    supabase.from('karaoke_sessions').select('id,playback_state').eq('id', sessionId).is('closed_at', null).maybeSingle(),
    readFallback(supabase, sessionId),
  ]);
  if (basic.error) return { error: basic.error.message, session: null };
  if (!basic.data) return { error: null, session: null };
  const controls: SessionControls = { supported: true, ...stored };
  return { error: null, session: { id: basic.data.id as string, playbackState: basic.data.playback_state as string, controls } };
}
