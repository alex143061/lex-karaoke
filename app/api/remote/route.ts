import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { loadOpenSession, missingColumn, setMemoryControls } from '../../../lib/phone-controls';

/**
 * Playback controls for guests' phones. The YouTube player lives in the host's browser,
 * so play/pause/stop are stored as a command the host screen picks up on its next poll.
 * "next" advances the queue directly, exactly like the host's skip button.
 */
const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const supabase = createClient(
  supabaseUrl || 'http://127.0.0.1:54321',
  serviceRoleKey || 'local-development-key-not-configured',
  { auth: { persistSession: false, autoRefreshToken: false } },
);

const actions = ['play', 'pause', 'stop', 'next'] as const;
type Action = (typeof actions)[number];

export async function POST(request: Request) {
  if (!supabaseUrl || !serviceRoleKey) {
    return NextResponse.json({ error: 'The server is not configured yet.' }, { status: 500 });
  }
  const body = await request.json().catch(() => ({}));
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId : '';
  const guestId = typeof body.guestId === 'string' ? body.guestId : '';
  const action = body.action as Action;
  if (!sessionId || !guestId) {
    return NextResponse.json({ error: 'Join the room first.' }, { status: 400 });
  }
  if (!actions.includes(action)) {
    return NextResponse.json({ error: 'Unknown control.' }, { status: 400 });
  }

  const { error, session } = await loadOpenSession(supabase, sessionId);
  if (error) return NextResponse.json({ error: 'Session lookup failed.' }, { status: 500 });
  if (!session) return NextResponse.json({ error: 'This room has ended.' }, { status: 404 });
  if (!session.controls.guestControls) {
    return NextResponse.json({ error: 'The host has locked the playback controls.' }, { status: 403 });
  }

  if (action === 'next') {
    // Only advance if the song the phone saw is still the one on stage, so two people
    // tapping Next at the same time skip one song, not two.
    const expected = typeof body.currentId === 'string' ? body.currentId : null;
    const { data: playing, error: playingError } = await supabase.from('queue_items')
      .select('id').eq('session_id', sessionId).eq('state', 'playing').limit(1).maybeSingle();
    if (playingError) return NextResponse.json({ error: 'Queue lookup failed.' }, { status: 500 });
    if ((playing?.id ?? null) !== expected) return NextResponse.json({ ok: true, stale: true });
    const { error: advanceError } = await supabase.rpc('advance_queue', { p_session_id: sessionId });
    if (advanceError) return NextResponse.json({ error: 'Could not skip the song.' }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  const commandAt = new Date().toISOString();
  if (session.inMemory) {
    setMemoryControls(sessionId, { command: action, commandAt });
    return NextResponse.json({ ok: true });
  }
  const { error: updateError } = await supabase.from('karaoke_sessions')
    .update({ remote_command: action, remote_command_at: commandAt })
    .eq('id', sessionId);
  if (missingColumn(updateError)) { setMemoryControls(sessionId, { command: action, commandAt }); return NextResponse.json({ ok: true }); }
  if (updateError) return NextResponse.json({ error: 'Could not send the command.' }, { status: 500 });
  return NextResponse.json({ ok: true });
}
