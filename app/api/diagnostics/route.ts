import { NextResponse } from 'next/server';

/** Writes YouTube player errors from the host screen to the server log, with the browser's user agent, to help troubleshooting. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const code = Number(body.code);
  const videoId = typeof body.videoId === 'string' ? body.videoId.slice(0, 20) : '';
  const host = body.host === 'nocookie' ? 'youtube-nocookie' : 'youtube';
  const agent = (request.headers.get('user-agent') || 'unknown').slice(0, 300);
  console.warn(`[lex-karaoke] player error ${Number.isFinite(code) ? code : '?'} on ${videoId || '?'} via ${host} | ${agent}`);
  return NextResponse.json({ ok: true });
}
