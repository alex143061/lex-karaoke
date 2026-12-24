import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { loadOpenSession } from '../../../../lib/phone-controls';

const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const supabase = createClient(
  supabaseUrl || 'http://127.0.0.1:54321',
  serviceRoleKey || 'local-development-key-not-configured',
  { auth: { persistSession: false, autoRefreshToken: false } },
);

export async function GET(request: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  if (!supabaseUrl || !serviceRoleKey) {
    return NextResponse.json({ error: 'Configure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.' }, { status: 500 });
  }
  const { sessionId } = await params;
  const [sessionResult, queueResult] = await Promise.all([
    loadOpenSession(supabase, sessionId),
    supabase.from('queue_items').select('id,video_id,title,channel,thumbnail,guest_id,guest_name,state')
      .eq('session_id', sessionId).in('state', ['playing', 'queued'])
      .order('created_at', { ascending: true }).order('id', { ascending: true }),
  ]);
  if (sessionResult.error) {
    return NextResponse.json({ error: 'Session lookup failed.' }, { status: 500 });
  }
  if (queueResult.error) {
    return NextResponse.json({ error: 'Queue lookup failed.' }, { status: 500 });
  }
  if (!sessionResult.session) {
    return NextResponse.json({ error: 'Session not found.' }, { status: 404 });
  }
  // Guest IDs are what prove ownership of a song, so never send them out. A phone sends its own ID
  // in a header and gets back "mine: true" on its songs instead.
  const viewer = (request.headers.get('x-guest-id') || '').slice(0, 64);
  const rows = (queueResult.data || []).map((row) => ({
    id: row.id,
    videoId: row.video_id,
    title: row.title,
    channel: row.channel,
    thumbnail: row.thumbnail,
    guestName: row.guest_name,
    mine: Boolean(viewer) && row.guest_id === viewer,
    state: row.state,
  }));
  return NextResponse.json({
    sessionId,
    playbackState: sessionResult.session.playbackState,
    controls: sessionResult.session.controls,
    current: rows.find((item) => item.state === 'playing') ?? null,
    queue: rows.filter((item) => item.state === 'queued'),
  });
}
