import type { SupabaseClient } from '@supabase/supabase-js';

// Optional for hosted setups: supabase/migrations/002_phone_controls.sql keeps phone commands in the database.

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

/**
 * Fallback when the database doesn't have the phone-control columns yet: keep commands in this
 * server process's memory. That works for the normal setup (one Node server on the host PC).
 * Hosted multi-instance setups (e.g. Vercel) should run the migration so every instance sees them.
 * Stored on globalThis so every route handler shares the same map.
 */
type MemoryControls = Omit<SessionControls, 'supported'>;
const memory: Map<string, MemoryControls> = ((globalThis as { __lexKaraokeControls?: Map<string, MemoryControls> }).__lexKaraokeControls ??= new Map());

export function memoryControls(sessionId: string): MemoryControls {
  return memory.get(sessionId) ?? { guestControls: true, command: null, commandAt: null };
}

export function setMemoryControls(sessionId: string, patch: Partial<MemoryControls>) {
  memory.set(sessionId, { ...memoryControls(sessionId), ...patch });
}

/**
 * Loads an open session with its playback state and phone-control columns.
 * Falls back to the original columns if the migration hasn't been run, so nothing breaks.
 */
export async function loadOpenSession(supabase: SupabaseClient, sessionId: string) {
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
    return { error: null, session: { id: full.data.id as string, playbackState: full.data.playback_state as string, controls, inMemory: false } };
  }
  const basic = await supabase.from('karaoke_sessions').select('id,playback_state').eq('id', sessionId).is('closed_at', null).maybeSingle();
  if (basic.error) return { error: basic.error.message, session: null };
  if (!basic.data) return { error: null, session: null };
  const controls: SessionControls = { supported: true, ...memoryControls(sessionId) };
  return { error: null, session: { id: basic.data.id as string, playbackState: basic.data.playback_state as string, controls, inMemory: true } };
}
