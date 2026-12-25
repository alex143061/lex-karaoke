'use client';

import { Check, Disc3, LoaderCircle, Plus, Search, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

export type Song = { videoId: string; title: string; channel: string; thumbnail: string };
/** `mine` is true when the song was requested by the phone asking for the snapshot. */
export type QueueItem = Song & { id: string; guestName: string; mine?: boolean; state: 'queued' | 'playing' };
export type Controls = { supported: boolean; guestControls: boolean; command: 'play' | 'pause' | 'stop' | null; commandAt: string | null };
export type Snapshot = { sessionId: string; playbackState: string; controls?: Controls; current: QueueItem | null; queue: QueueItem[] };
type SearchReply = { results?: Song[]; cached?: boolean; error?: string };

/** POST JSON. `status` is the HTTP status, or 0 when the request never reached the server. */
export async function apiCall<T = { ok?: boolean; error?: string }>(path: string, body: unknown): Promise<T & { error?: string; status: number }> {
  try {
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok && !data.error) data.error = `Request failed (${res.status}).`;
    return { ...data, status: res.status };
  } catch {
    return { error: 'Network error. Check your Wi-Fi connection.', status: 0 } as T & { error?: string; status: number };
  }
}

export function BrandMark() {
  return <span className="brand-mark"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" /><path d="M19 10v2a7 7 0 0 1-14 0v-2" /></svg></span>;
}

export function Thumb({ src, className = '' }: { src?: string; className?: string }) {
  return src ? <span className={`thumb ${className}`}><img src={src} alt="" loading="lazy" /></span> : <div className={`thumb thumb-fallback ${className}`}><Disc3 size={18} /></div>;
}

export function PlayingBars({ paused = false }: { paused?: boolean }) {
  return <div className={`playing-bars ${paused ? 'is-paused' : ''}`} aria-hidden="true"><i /><i /><i /><i /></div>;
}

/**
 * Slides list rows to their new place when the order changes (a song ends, or one is removed).
 * Put the returned ref on the list and `data-flip={id}` on each row.
 */
export function useFlip<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const tops = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const next = new Map<string, number>();
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    ref.current?.querySelectorAll<HTMLElement>('[data-flip]').forEach((row) => {
      const id = row.dataset.flip!;
      const top = row.offsetTop - ref.current!.offsetTop;
      const before = tops.current.get(id);
      next.set(id, top);
      if (!still && before !== undefined && before !== top) {
        row.animate([{ transform: `translateY(${before - top}px)` }, { transform: 'none' }], { duration: 480, easing: 'cubic-bezier(.2,.8,.2,1)' });
      }
    });
    tops.current = next;
  });
  return ref;
}

/** Short-lived toast message that clears itself. */
export function useToast(duration = 3200) {
  const [message, setMessage] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((text: string) => {
    setMessage(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(''), duration);
  }, [duration]);
  const clear = useCallback(() => setMessage(''), []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return { message, show, clear };
}

/**
 * Polls the session snapshot. Refreshes immediately when the tab becomes visible again
 * (phones suspend timers when the screen locks). Calls onGone once if the session is closed.
 * `guestId` marks this phone's own songs; `background` keeps polling while the tab is hidden
 * (the host screen must keep reacting to phones even when it isn't the visible tab).
 */
export function useSnapshot(sessionId: string | undefined, onGone: () => void, options: { interval?: number; guestId?: string; background?: boolean } = {}) {
  const { interval = 2500, guestId = '', background = false } = options;
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [online, setOnline] = useState(true);
  const goneRef = useRef(onGone);
  goneRef.current = onGone;

  const refresh = useCallback(async () => {
    if (!sessionId) return;
    try {
      const res = await fetch(`/api/snapshot/${sessionId}`, { cache: 'no-store', headers: guestId ? { 'x-guest-id': guestId } : undefined });
      if (res.status === 404) { setSnapshot(null); goneRef.current(); return; }
      if (!res.ok) throw new Error();
      setSnapshot(await res.json());
      setOnline(true);
    } catch {
      setOnline(false);
    }
  }, [sessionId, guestId]);

  useEffect(() => {
    if (!sessionId) { setSnapshot(null); return; }
    refresh();
    const id = setInterval(() => { if (background || document.visibilityState === 'visible') refresh(); }, interval);
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVisible); };
  }, [sessionId, interval, background, refresh]);

  return { snapshot, setSnapshot, refresh, online };
}

export function SearchPanel({ sessionId, queuedIds, onAdd, autoFocus = false }: {
  sessionId: string;
  queuedIds: Set<string>;
  onAdd: (song: Song) => Promise<boolean>;
  autoFocus?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Song[]>([]);
  const [searched, setSearched] = useState('');
  const [error, setError] = useState('');
  const [cached, setCached] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState('');
  const requestRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (autoFocus) inputRef.current?.focus({ preventScroll: true }); }, [autoFocus]);

  async function search(event: React.FormEvent) {
    event.preventDefault();
    const term = query.trim();
    if (term.length < 2) { setError('Type at least 2 characters.'); return; }
    inputRef.current?.blur(); // close the phone keyboard so results are visible
    const id = ++requestRef.current;
    setLoading(true); setError(''); setResults([]); setCached(false); setSearched(term);
    const data = await apiCall<SearchReply>('/api/search', { sessionId, query: term });
    if (id !== requestRef.current) return;
    setResults(data.results || []);
    setCached(Boolean(data.cached));
    setError(data.error || '');
    setLoading(false);
  }

  function clearSearch() {
    requestRef.current += 1;
    setQuery(''); setResults([]); setSearched(''); setError(''); setLoading(false);
    inputRef.current?.focus();
  }

  async function add(song: Song) {
    setBusyId(song.videoId);
    await onAdd(song);
    setBusyId('');
  }

  return <div className="search-panel">
    <form className="search-form" onSubmit={search} role="search">
      <label className="search-box">
        <Search size={18} />
        <input ref={inputRef} type="search" enterKeyHint="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Song title or artist" aria-label="Search song title or artist" maxLength={100} autoComplete="off" />
        {query && <button type="button" className="search-clear" onClick={clearSearch} aria-label="Clear search"><X size={16} /></button>}
      </label>
      <button className="button button-primary search-go" type="submit" disabled={loading || query.trim().length < 2}>{loading ? <LoaderCircle size={17} className="spin" /> : 'Search'}</button>
    </form>
    {loading && <div className="result-list">{[0, 1, 2].map((i) => <div className="result-row skeleton" key={i}><div className="thumb" /><div className="result-copy"><span /><span /></div></div>)}</div>}
    {error && <div className="inline-error">{error}</div>}
    {cached && results.length > 0 && <div className="cache-label">Saved results</div>}
    {!loading && searched && searched === query.trim() && results.length === 0 && !error && <div className="inline-state">No matches. Try just the song title.</div>}
    {!loading && !searched && !results.length && <p className="search-hint">We add “karaoke” to your search automatically, so you get versions with lyrics.</p>}
    <div className="result-list">{results.map((song, index) => {
      const inQueue = queuedIds.has(song.videoId);
      const busy = busyId === song.videoId;
      return <article className="result-row" key={song.videoId} style={{ '--i': Math.min(index, 8) } as React.CSSProperties}>
        <Thumb src={song.thumbnail} />
        <div className="result-copy"><strong>{decodeEntities(song.title)}</strong><span>{decodeEntities(song.channel)}</span></div>
        <button className={`add-button ${inQueue ? 'is-added' : ''}`} onClick={() => add(song)} disabled={busy || inQueue} aria-label={inQueue ? 'Already in queue' : `Add ${song.title}`}>
          {busy ? <LoaderCircle size={17} className="spin" /> : inQueue ? <><Check size={16} /> Added</> : <><Plus size={16} /> Add</>}
        </button>
      </article>;
    })}</div>
  </div>;
}

/** YouTube API titles arrive HTML-escaped (&amp;, &#39;). */
export function decodeEntities(value: string) {
  return value.replace(/&(amp|lt|gt|quot|#39|#x27);/g, (_, code: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'" } as Record<string, string>)[code]);
}
