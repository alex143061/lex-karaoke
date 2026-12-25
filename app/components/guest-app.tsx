'use client';

import { Clock3, Disc3, ListMusic, Lock, LogOut, Mic2, Pause, Play, Search, SkipForward, Sparkles, Square, User, Users, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { apiCall, BrandMark, decodeEntities, PlayingBars, QueueItem, SearchPanel, Song, Thumb, useFlip, useSnapshot, useToast } from './shared';
import Globe from './globe';

type Tab = 'search' | 'queue' | 'mine';
type Stage = 'loading' | 'join' | 'joined' | 'ended';
const storageKey = (sessionId: string) => `lex-karaoke-guest-${sessionId}`;

export default function GuestApp({ sessionId }: { sessionId: string }) {
  const [stage, setStage] = useState<Stage>('loading');
  const [nickname, setNickname] = useState('');
  const [guestId, setGuestId] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState('');
  const [tab, setTab] = useState<Tab>('search');
  const toast = useToast();
  const { snapshot, refresh, online } = useSnapshot(sessionId, () => setStage('ended'), { guestId });

  // Restore an earlier join on this phone so a refresh or re-scan doesn't ask for the name again.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey(sessionId)) || 'null') as { id?: string; nickname?: string } | null;
      if (saved?.id && saved.nickname) { setGuestId(saved.id); setNickname(saved.nickname); setStage('joined'); return; }
    } catch { /* ignore broken storage */ }
    setStage('join');
  }, [sessionId]);

  const current = snapshot?.current ?? null;
  const queue = snapshot?.queue ?? [];
  const upNext = queue[0] ?? null;
  const mine = useMemo(() => queue.map((item, index) => ({ item, position: index + 1 })).filter(({ item }) => item.mine), [queue]);
  const queuedIds = useMemo(() => new Set([...(current ? [current.videoId] : []), ...queue.map((q) => q.videoId)]), [current, queue]);
  const lineupRef = useFlip<HTMLOListElement>();
  const onStage = Boolean(current?.mine);
  const nextMine = mine[0];
  const status: 'stage' | 'next' | 'waiting' | 'none' = onStage ? 'stage' : nextMine?.position === 1 ? 'next' : nextMine ? 'waiting' : 'none';

  // Buzz the phone when it's this guest's turn.
  const lastStatus = useRef(status);
  useEffect(() => {
    if (lastStatus.current !== status && (status === 'stage' || status === 'next')) navigator.vibrate?.(status === 'stage' ? [200, 80, 200] : 120);
    lastStatus.current = status;
  }, [status]);

  async function join(event: React.FormEvent) {
    event.preventDefault();
    const name = nickname.trim();
    if (!name) { setJoinError('Please enter your name.'); return; }
    setJoining(true); setJoinError('');
    const data = await apiCall<{ guestId?: string; guestName?: string }>('/api/session/join', { sessionId, guestName: name });
    setJoining(false);
    if (data.error || !data.guestId) { setJoinError(data.status === 404 ? 'This room has ended. Scan the QR code on the host screen again.' : data.error || 'Could not join this room.'); return; }
    const finalName = data.guestName || name;
    localStorage.setItem(storageKey(sessionId), JSON.stringify({ id: data.guestId, nickname: finalName }));
    setGuestId(data.guestId); setNickname(finalName); setStage('joined'); setTab('search');
  }

  function leave() {
    if (!window.confirm('Leave this room? Your queued songs will stay in the lineup.')) return;
    localStorage.removeItem(storageKey(sessionId));
    setGuestId(''); setStage('join');
  }

  async function addSong(song: Song) {
    const reply = await apiCall('/api/queue/add', { sessionId, guestId, guestName: nickname, song });
    if (reply.error) { toast.show(reply.error); return false; }
    toast.show(`Added “${decodeEntities(song.title)}”`);
    navigator.vibrate?.(30);
    refresh();
    return true;
  }

  // Remote playback controls. The host screen runs the player; we send it a command.
  const [busyControl, setBusyControl] = useState('');
  const [optimistic, setOptimistic] = useState<{ state: string; from: string } | null>(null);
  const serverState = snapshot?.playbackState ?? 'paused';
  useEffect(() => { if (optimistic && serverState !== optimistic.from) setOptimistic(null); }, [serverState, optimistic]);
  useEffect(() => { if (!optimistic) return; const t = setTimeout(() => setOptimistic(null), 6000); return () => clearTimeout(t); }, [optimistic]);
  const shownState = optimistic?.state ?? serverState;
  const isPlaying = Boolean(current) && (shownState === 'playing' || shownState === 'buffering');
  const controlsLocked = snapshot?.controls?.guestControls === false;

  async function control(action: 'play' | 'pause' | 'stop' | 'next') {
    if (action === 'next' && current && !current.mine && !window.confirm(`Skip ${current.guestName}’s song?`)) return;
    setBusyControl(action);
    const reply = await apiCall('/api/remote', { sessionId, guestId, action, currentId: current?.id ?? null });
    setBusyControl('');
    if (reply.error) { toast.show(reply.error); return; }
    navigator.vibrate?.(20);
    if (action === 'play' || action === 'pause' || action === 'stop') setOptimistic({ state: action === 'play' ? 'playing' : 'paused', from: serverState });
    toast.show(action === 'next' ? (current ? 'Skipping to the next song…' : 'Starting the first song…') : action === 'play' ? 'Playing…' : action === 'pause' ? 'Paused.' : 'Stopped.');
    refresh();
  }

  async function removeSong(item: QueueItem) {
    const reply = await apiCall('/api/queue/remove', { sessionId, itemId: item.id, guestId });
    toast.show(reply.error || 'Removed from the lineup.');
    refresh();
  }

  const header = <header className="guest-header">
    <a className="brand" href={`/join/${sessionId}`}><BrandMark /><span>lex-karaoke</span></a>
    <span className={`connection ${online && snapshot ? 'is-online' : ''}`}><span />{online ? (snapshot ? 'Live' : 'Connecting') : 'Reconnecting'}</span>
  </header>;

  if (stage === 'loading') return <main className="guest-shell">{header}<div className="guest-center"><Disc3 size={32} className="spin" /></div></main>;

  if (stage === 'ended') return <main className="guest-shell">{header}
    <section className="guest-center ended-card">
      <div className="ended-icon"><Mic2 size={30} /></div>
      <h1>That’s a wrap.</h1>
      <p>The host has ended this karaoke room. Thanks for singing!</p>
      <p className="muted-small">Scan the new QR code on the host screen to join the next room.</p>
    </section>
  </main>;

  if (stage === 'join') return <main className="guest-shell">{header}
    <section className="join-panel">
      <div className="join-globe"><Globe /></div>
      <h1><span className="lyric lyric-intro">Find your voice.</span></h1>
      <p>Pick a stage name, then add songs to the room’s shared lineup.</p>
      {snapshot && <div className="join-room-peek">
        {current ? <><PlayingBars paused={snapshot.playbackState !== 'playing'} /><span>Now playing <strong>{decodeEntities(current.title)}</strong></span></> : <><Disc3 size={16} /><span>The stage is open, so be the first to sing.</span></>}
        <small>{queue.length} in line</small>
      </div>}
      <form onSubmit={join} className="join-form">
        <label htmlFor="nickname">Your name</label>
        <input id="nickname" maxLength={24} placeholder="e.g. Jules" value={nickname} onChange={(e) => setNickname(e.target.value)} autoComplete="nickname" enterKeyHint="go" autoFocus />
        <button className="button button-primary button-wide button-big" disabled={joining || !nickname.trim()}>{joining ? <Disc3 size={18} className="spin" /> : <Mic2 size={18} />} Join the room</button>
      </form>
      {joinError && <p className="notice" role="alert">{joinError}</p>}
    </section>
  </main>;

  return <main className="guest-shell has-tabbar">
    {header}

    {/* Personal status banner: the thing a guest most wants to know */}
    <section className={`turn-banner turn-${status}`} aria-live="polite">
      {status === 'stage' && <><Mic2 size={22} /><div><strong>You’re on stage!</strong><span>Grab the mic, {nickname}.</span></div></>}
      {status === 'next' && <><Sparkles size={22} /><div><strong>You’re up next!</strong><span>Get ready: “{decodeEntities(nextMine!.item.title)}”</span></div></>}
      {status === 'waiting' && <><Clock3 size={22} /><div><strong>{nextMine!.position - 1} song{nextMine!.position === 2 ? '' : 's'} ahead of you</strong><span>Your next pick: “{decodeEntities(nextMine!.item.title)}”</span></div></>}
      {status === 'none' && <><User size={22} /><div><strong>Hi {nickname}!</strong><span>You have no songs in line. Search below to add one.</span></div></>}
    </section>

    <section className="now-card">
      <div className="now-card-bg" style={current?.thumbnail ? { backgroundImage: `url(${current.thumbnail})` } : undefined} />
      <div className="now-card-inner">
        <div className="eyebrow">{isPlaying ? <><PlayingBars /> Now playing</> : current ? <>Paused</> : <>On stage</>}</div>
        {current ? <div className="now-main">
          <Thumb src={current.thumbnail} className="now-thumb" />
          <div className="now-copy"><strong>{decodeEntities(current.title)}</strong><span><Mic2 size={12} /> {current.mine ? 'You' : current.guestName}</span></div>
        </div> : <div className="now-empty"><Disc3 size={22} /><span>{queue.length ? 'Songs are waiting. Tap Start to begin.' : 'Nothing playing yet. Add a song to start the night.'}</span></div>}

        <div className={`remote-controls ${controlsLocked ? 'is-locked' : ''}`} role="group" aria-label="Playback controls">
          {current
            ? <button className="remote-button is-primary" onClick={() => control(isPlaying ? 'pause' : 'play')} disabled={controlsLocked || Boolean(busyControl)}>
                {isPlaying ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}<span>{isPlaying ? 'Pause' : 'Play'}</span>
              </button>
            : <button className="remote-button is-primary" onClick={() => control('next')} disabled={controlsLocked || !queue.length || Boolean(busyControl)}>
                <Play size={22} fill="currentColor" /><span>Start</span>
              </button>}
          <button className="remote-button" onClick={() => control('stop')} disabled={controlsLocked || !current || Boolean(busyControl)}><Square size={18} fill="currentColor" /><span>Stop</span></button>
          <button className="remote-button" onClick={() => control('next')} disabled={controlsLocked || !current || Boolean(busyControl)}><SkipForward size={20} /><span>Next</span></button>
        </div>
        {controlsLocked && <p className="remote-locked"><Lock size={12} /> The host has locked playback controls.</p>}

        <div className="next-strip">
          <span className="next-label">Up next</span>
          {upNext ? <><Thumb src={upNext.thumbnail} className="next-thumb" /><div className="next-copy"><strong>{decodeEntities(upNext.title)}</strong><span>{upNext.mine ? 'You' : upNext.guestName}</span></div></> : <span className="next-empty">Open slot. Grab it!</span>}
        </div>
      </div>
    </section>

    <div className="guest-tab-body" key={tab}>
      {tab === 'search' && <section className="guest-section">
        <div className="section-heading"><div><h2>Search</h2></div><span className="search-count">{queue.length} in line</span></div>
        <SearchPanel sessionId={sessionId} queuedIds={queuedIds} onAdd={addSong} />
      </section>}

      {tab === 'queue' && <section className="guest-section">
        <div className="section-heading"><div><h2>Coming up</h2></div><span className="search-count">{queue.length} songs</span></div>
        {queue.length ? <ol className="lineup" ref={lineupRef}>{queue.map((item, index) => <LineupRow key={item.id} item={item} position={index + 1} own={Boolean(item.mine)} onRemove={() => removeSong(item)} />)}</ol>
          : <EmptyState icon={<ListMusic size={22} />} title="The lineup is empty" text="Be the first. Add a song from Search." action={() => setTab('search')} />}
      </section>}

      {tab === 'mine' && <section className="guest-section">
        <div className="section-heading"><div><h2>My songs</h2><span className="search-count">Singing as {nickname}</span></div><button className="button button-outline button-small" onClick={leave}><LogOut size={14} /> Leave</button></div>
        {onStage && current && <div className="mine-stage"><PlayingBars /><span>On stage now: <strong>{decodeEntities(current.title)}</strong></span></div>}
        {mine.length ? <ol className="lineup" ref={lineupRef}>{mine.map(({ item, position }) => <LineupRow key={item.id} item={item} position={position} own onRemove={() => removeSong(item)} eta />)}</ol>
          : !onStage && <EmptyState icon={<Mic2 size={22} />} title="No songs yet" text="Your picks show up here with your place in line." action={() => setTab('search')} />}
      </section>}
    </div>

    <nav className="tabbar" aria-label="Sections" style={{ '--tab': ['search', 'queue', 'mine'].indexOf(tab) } as React.CSSProperties}>
      <TabButton active={tab === 'search'} onClick={() => setTab('search')} icon={<Search size={20} />} label="Search" />
      <TabButton active={tab === 'queue'} onClick={() => setTab('queue')} icon={<ListMusic size={20} />} label="Lineup" badge={queue.length} />
      <TabButton active={tab === 'mine'} onClick={() => setTab('mine')} icon={<Users size={20} />} label="My songs" badge={mine.length} highlight={status === 'next' || status === 'stage'} />
    </nav>

    {toast.message && <div className="toast" role="status">{toast.message}<button onClick={toast.clear} aria-label="Dismiss"><X size={15} /></button></div>}
  </main>;
}

function TabButton({ active, onClick, icon, label, badge, highlight }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string; badge?: number; highlight?: boolean }) {
  return <button className={`tab-button ${active ? 'is-active' : ''}`} onClick={onClick} aria-current={active ? 'page' : undefined}>
    <span className="tab-icon">{icon}{badge ? <span className={`tab-badge ${highlight ? 'is-hot' : ''}`}>{badge}</span> : null}</span>
    <span>{label}</span>
  </button>;
}

function LineupRow({ item, position, own, onRemove, eta = false }: { item: QueueItem; position: number; own: boolean; onRemove: () => void; eta?: boolean }) {
  return <li data-flip={item.id} className={`lineup-row ${own ? 'is-own' : ''} ${position === 1 ? 'is-next' : ''}`}>
    <span className="lineup-pos">{position === 1 ? 'Next' : `#${position}`}</span>
    <Thumb src={item.thumbnail} />
    <div className="lineup-copy">
      <strong>{decodeEntities(item.title)}</strong>
      <span>{own ? 'You' : item.guestName}{eta && position > 1 ? ` · ${position - 1} song${position > 2 ? 's' : ''} ahead` : ''}</span>
    </div>
    {own && <button className="remove-button" onClick={onRemove} aria-label={`Remove ${item.title}`}><X size={16} /></button>}
  </li>;
}

function EmptyState({ icon, title, text, action }: { icon: React.ReactNode; title: string; text: string; action?: () => void }) {
  return <div className="empty-state">{icon}<strong>{title}</strong><span>{text}</span>{action && <button className="button button-outline button-small" onClick={action}><Search size={14} /> Find a song</button>}</div>;
}
