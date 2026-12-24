import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { missingColumn, setMemoryControls } from '../../../../lib/phone-controls';

const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const supabase = createClient(
  supabaseUrl || 'http://127.0.0.1:54321',
  serviceRoleKey || 'local-development-key-not-configured',
  { auth: { persistSession: false, autoRefreshToken: false } },
);

/** Host-only: lock or unlock guests' phone playback controls. */
export async function POST(request: Request) {
  if (!supabaseUrl || !serviceRoleKey) {
    return NextResponse.json({ error: 'The server is not configured yet.' }, { status: 500 });
  }
  const body = await request.json().catch(() => ({}));
  const sessionId = body.sessionId;
  const token = body.token;
  if (!sessionId || !token || typeof body.guestControls !== 'boolean') {
    return NextResponse.json({ error: 'Host permission is required.' }, { status: 403 });
  }
  const { data } = await supabase.from('karaoke_sessions').select('host_token_hash').eq('id', sessionId).is('closed_at', null).maybeSingle();
  if (!data || data.host_token_hash !== createHash('sha256').update(token).digest('hex')) {
    return NextResponse.json({ error: 'Host permission is required.' }, { status: 403 });
  }
  const { error } = await supabase.from('karaoke_sessions').update({ guest_controls: body.guestControls }).eq('id', sessionId);
  if (missingColumn(error)) { setMemoryControls(sessionId, { guestControls: body.guestControls }); return NextResponse.json({ ok: true }); }
  if (error) return NextResponse.json({ error: 'Could not save the setting.' }, { status: 500 });
  return NextResponse.json({ ok: true });
}
