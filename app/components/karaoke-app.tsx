'use client';

import GuestApp from './guest-app';
import HostApp from './host-app';

type Props = { mode: 'host' | 'guest'; sessionId?: string };

export default function KaraokeApp({ mode, sessionId }: Props) {
  return mode === 'guest' && sessionId ? <GuestApp sessionId={sessionId} /> : <HostApp />;
}
