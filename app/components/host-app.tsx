'use client';

import QRCode from 'qrcode';
import { Check, ChevronDown, Copy, Disc3, ListMusic, LoaderCircle, Maximize2, Mic2, Pause, Play, QrCode, SkipForward, Smartphone, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiCall, BrandMark, decodeEntities, PlayingBars, QueueItem, SearchPanel, Song, Thumb, useSnapshot, useToast } from './shared';

type Player = {
  loadVideoById: (id: string) => void; playVideo: () => void; pauseVideo: () => void; stopVideo: () => void; destroy: () => void;
  getCurrentTime?: () => number; getDuration?: () => number;
};
type PlayerApi = { Player: new (element: HTMLElement, options: Record<string, unknown>) => Player };
declare global { interface Window { YT?: PlayerApi; onYouTubeIframeAPIReady?: () => void } }

const hostStorageKey = 'lex-karaoke-host';
const playerHostKey = 'lex-karaoke-player-host';
const ytErrors: Record<number, string> = {
  2: 'Invalid video link',
  5: 'The browser’s video player failed',
  100: 'Video was removed or is private',
  101: 'The video owner doesn’t allow playing it outside YouTube',
  150: 'The video owner doesn’t allow playing it outside YouTube',
  152: 'YouTube refused to play this video here',
  153: 'YouTube didn’t receive this page’s address (referrer). A privacy setting or extension may be blocking it',
};
/** Errors caused by the video itself. Skip those. Anything else is the browser/player, and skipping would drain the queue. */
const videoErrors = new Set([2, 100, 101, 150]);
type PlayerError = { code: number; text: string; title: string };

export default function HostApp() {
  const [serviceReady, setServiceReady] = useState<boolean | null>(null);
  const [sessionId, setSessionId] = useState('');
  const [hostToken, setHostToken] = useState('');
  const [joinUrl, setJoinUrl] = useState('');
  const [qrData, setQrData] = useState('');
  const [hostPin, setHostPin] = useState('');
  const [starting, setStarting] = useState(false);
  const [pinError, setPinError] = useState('');
  const [qrOpen, setQrOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [playerState, setPlayerState] = useState<'idle' | 'playing' | 'paused' | 'buffering'>('idle');
  const [playerError, setPlayerError] = useState<PlayerError | null>(null);
  // Which YouTube embed host to use. "nocookie" is the fallback for browsers/extensions that break youtube.com embeds.
  const [playerHost, setPlayerHost] = useState<'youtube' | 'nocookie'>('youtube');
  const retryRef = useRef({ videoId: '', count: 0 });
  useEffect(() => { if (localStorage.getItem(playerHostKey) === 'nocookie') setPlayerHost('nocookie'); }, []);
  // Browsers only allow sound/autoplay after the page has been clicked once. After a refresh, ask for that click.
  const [needsClick, setNeedsClick] = useState(false);
  const toast = useToast(4500);
  const showToast = toast.show;

  const endRoom = useCallback((message?: string) => {
    localStorage.removeItem(hostStorageKey);
    setSessionId(''); setHostToken(''); setJoinUrl('');
    if (message) showToast(message);
  }, [showToast]);

  const { snapshot, refresh, online } = useSnapshot(sessionId || undefined, () => endRoom('This session was closed.'), { interval: 2000, background: true });
  const current = snapshot?.current ?? null;
  const queue = snapshot?.queue ?? [];
  const upNext = queue[0] ?? null;
  const queuedIds = useMemo(() => new Set([...(current ? [current.videoId] : []), ...queue.map((q) => q.videoId)]), [current, queue]);

  // Refs so the YouTube player callbacks always see the latest values (they are bound once at mount).
  const playerRef = useRef<Player | null>(null);
  const playerNodeRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const readyRef = useRef(false);
  const loadedVideoRef = useRef('');
  const playedRef = useRef(false);
  const skippingForRef = useRef('');
  const authRef = useRef({ sessionId: '', token: '' });
  const currentRef = useRef<QueueItem | null>(null);
  authRef.current = { sessionId, token: hostToken };
  currentRef.current = current;

  useEffect(() => {
    fetch('/api/health').then((r) => r.json()).then((d) => setServiceReady(Boolean(d.configured))).catch(() => setServiceReady(false));
  }, []);

  useEffect(() => {
    const activation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
    if (activation && !activation.hasBeenActive) setNeedsClick(true);
    const clear = () => setNeedsClick(false);
    window.addEventListener('pointerdown', clear, { once: true });
    window.addEventListener('keydown', clear, { once: true });
    return () => { window.removeEventListener('pointerdown', clear); window.removeEventListener('keydown', clear); };
  }, []);

  // Embedded browsers (VS Code's Simple Browser, other Electron apps) lack the video codecs YouTube needs.
  const [embeddedBrowser, setEmbeddedBrowser] = useState(false);
  useEffect(() => { setEmbeddedBrowser(/Electron\//.test(navigator.userAgent)); }, []);

  // Restore an open session after a refresh.
  useEffect(() => {
    // "#resume=<session>.<token>" moves the host role to another browser (see "Open in your browser").
    const resume = window.location.hash.match(/^#resume=([\w-]+)\.([\w-]+)$/);
    if (resume) {
      localStorage.setItem(hostStorageKey, JSON.stringify({ sessionId: resume[1], token: resume[2] }));
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    let stored: { sessionId?: string; token?: string } | null = null;
    try { stored = JSON.parse(localStorage.getItem(hostStorageKey) || 'null'); } catch { /* ignore */ }
    if (!stored?.sessionId || !stored.token) return;
    apiCall<{ sessionId?: string; hostToken?: string; joinUrl?: string }>('/api/session/restore', { sessionId: stored.sessionId, token: stored.token }).then((data) => {
      if (data.error || !data.sessionId) {
        // Forget the room only if the server says it's gone or the token is wrong, not on a network blip.
        if ([400, 403, 404].includes(data.status)) localStorage.removeItem(hostStorageKey);
        return;
      }
      setHostToken(stored!.token!); setJoinUrl(data.joinUrl || ''); setSessionId(data.sessionId);
    });
  }, []);

  useEffect(() => {
    if (!joinUrl) { setQrData(''); return; }
    QRCode.toDataURL(joinUrl, { width: 512, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#101919', light: '#ffffff' } }).then(setQrData).catch(() => setQrData(''));
  }, [joinUrl]);

  const skip = useCallback(async (reason?: string) => {
    const { sessionId: id, token } = authRef.current;
    const playing = currentRef.current?.id || 'none';
    if (!id || skippingForRef.current === playing) return; // avoid double-advancing on the same song
    skippingForRef.current = playing;
    const reply = await apiCall('/api/host/skip', { sessionId: id, token });
    if (reply.error) { showToast(reply.error); skippingForRef.current = ''; }
    else if (reason) showToast(reason);
    await refresh();
  }, [refresh, showToast]);
  const skipRef = useRef(skip);
  skipRef.current = skip;

  const loadVideo = useCallback((videoId: string, force = false) => {
    const player = playerRef.current;
    if (!player || !readyRef.current) return; // onReady will pick it up
    if (force || loadedVideoRef.current !== videoId) {
      loadedVideoRef.current = videoId;
      playedRef.current = false;
      setPlayerError(null);
      player.loadVideoById(videoId);
    } else {
      player.playVideo();
    }
  }, []);

  const reportPlayback = useCallback((state: 'playing' | 'paused' | 'buffering') => {
    const { sessionId: id, token } = authRef.current;
    if (id) apiCall('/api/host/playback', { sessionId: id, token, state });
  }, []);

  // Mount the YouTube player once the stage exists.
  const roomOpen = Boolean(snapshot);
  useEffect(() => {
    const container = playerNodeRef.current;
    if (!roomOpen || !container) return;
    let cancelled = false;
    const mount = () => {
      if (cancelled || !window.YT?.Player) return;
      // YouTube replaces the element it's given with an iframe, so give it a throwaway child
      // instead of the React-managed node (otherwise a remount can attach to a detached element).
      container.replaceChildren();
      const target = document.createElement('div');
      container.appendChild(target);
      playerRef.current = new window.YT.Player(target, {
        width: '100%', height: '100%',
        ...(playerHost === 'nocookie' ? { host: 'https://www.youtube-nocookie.com' } : {}),
        playerVars: { playsinline: 1, rel: 0, origin: window.location.origin },
        events: {
          onReady: () => {
            readyRef.current = true;
            if (currentRef.current) loadVideo(currentRef.current.videoId);
          },
          onStateChange: (event: { data: number }) => {
            if (event.data === 1) {
              playedRef.current = true; retryRef.current.count = 0;
              setPlayerError(null); setPlayerState('playing'); reportPlayback('playing');
              // The fallback player worked in this browser, so keep using it.
              if (playerHost === 'nocookie') localStorage.setItem(playerHostKey, 'nocookie');
            }
            else if (event.data === 2) { setPlayerState('paused'); reportPlayback('paused'); }
            else if (event.data === 3) { setPlayerState('buffering'); reportPlayback('buffering'); }
            else if (event.data === 0) {
              // Only advance when the song really reached its end, not on a spurious "ended" during loading.
              const player = playerRef.current;
              const duration = player?.getDuration?.() || 0;
              const time = player?.getCurrentTime?.() || 0;
              if (playedRef.current && (!duration || time >= duration - 3)) { setPlayerState('idle'); skipRef.current(); }
            }
          },
          onError: (event: { data: number }) => {
            const text = ytErrors[event.data] || 'The YouTube player reported a problem';
            const title = decodeEntities(currentRef.current?.title || 'This song');
            console.warn(`[lex-karaoke] YouTube player error ${event.data}: ${text}`);
            apiCall('/api/diagnostics', { code: event.data, videoId: currentRef.current?.videoId, host: playerHost });
            setPlayerState('idle');
            if (videoErrors.has(event.data)) {
              skipRef.current(`Skipped “${title}”: ${text} (error ${event.data}).`);
              return;
            }
            // Browser/player errors (like 5) are often temporary or caused by extensions that
            // block youtube.com embeds. Retry once, then fall back to the privacy-enhanced player.
            const videoId = currentRef.current?.videoId || '';
            const retry = retryRef.current;
            if (retry.videoId !== videoId) { retry.videoId = videoId; retry.count = 0; }
            retry.count += 1;
            if (videoId && retry.count === 1) {
              showToast('The video stumbled. Retrying…');
              setTimeout(() => { if (currentRef.current?.videoId === videoId) loadVideo(videoId, true); }, 1200);
              return;
            }
            if (videoId && retry.count === 2 && playerHost === 'youtube') {
              showToast('Retrying with YouTube’s privacy-enhanced player…');
              setPlayerHost('nocookie'); // remounts the player; onReady reloads the song
              return;
            }
            setPlayerError({ code: event.data, text, title });
          },
        },
      }) as unknown as Player;
    };
    if (window.YT?.Player) mount();
    else {
      if (!document.querySelector('script[data-youtube-iframe]')) {
        const script = document.createElement('script');
        script.src = 'https://www.youtube.com/iframe_api';
        script.dataset.youtubeIframe = 'true';
        document.head.appendChild(script);
      }
      const prior = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { prior?.(); mount(); };
    }
    return () => {
      cancelled = true;
      readyRef.current = false;
      loadedVideoRef.current = '';
      try { playerRef.current?.destroy(); } catch { /* already gone */ }
      playerRef.current = null;
      container.replaceChildren();
    };
  }, [roomOpen, playerHost, loadVideo, reportPlayback, showToast]);

  // Whenever the server's "playing" song changes, load it (or stop if nothing is on stage).
  useEffect(() => {
    skippingForRef.current = '';
    setPlayerError(null);
    if (current?.videoId) loadVideo(current.videoId);
    else if (readyRef.current && loadedVideoRef.current) {
      playerRef.current?.stopVideo();
      loadedVideoRef.current = '';
      setPlayerState('idle');
    }
  }, [current?.id, current?.videoId, loadVideo]);

  // Commands sent from guests' phones (play / pause / stop). Ignore whatever was pending before this page opened.
  const commandSeenRef = useRef<string | null | undefined>(undefined);
  const commandAt = snapshot?.controls?.commandAt ?? null;
  const command = snapshot?.controls?.command ?? null;
  useEffect(() => { commandSeenRef.current = undefined; }, [sessionId]);
  useEffect(() => {
    if (!snapshot) return;
    if (commandSeenRef.current === undefined) { commandSeenRef.current = commandAt; return; }
    if (commandAt === commandSeenRef.current) return;
    commandSeenRef.current = commandAt;
    if (command === 'pause') { playerRef.current?.pauseVideo(); showToast('Paused from a phone.'); }
    else if (command === 'stop') {
      playerRef.current?.stopVideo();
      setPlayerState('paused'); reportPlayback('paused');
      showToast('Stopped from a phone. Play starts the song from the top.');
    } else if (command === 'play') { playRef.current(); showToast('Play pressed on a phone.'); }
  }, [commandAt, command, roomOpen, reportPlayback, showToast]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keyboard shortcuts for TV use: Space/K play-pause, N next song, F fullscreen.
  const playerStateRef = useRef(playerState);
  playerStateRef.current = playerState;
  useEffect(() => {
    if (!roomOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target && (/^(INPUT|TEXTAREA|SELECT|BUTTON|A|SUMMARY)$/.test(target.tagName) || target.isContentEditable)) return;
      const key = event.key.toLowerCase();
      if (key === ' ' || key === 'k') {
        event.preventDefault();
        const state = playerStateRef.current;
        if (state === 'playing' || state === 'buffering') playerRef.current?.pauseVideo();
        else playRef.current();
      } else if (key === 'n') {
        skipRef.current();
      } else if (key === 'f') {
        if (document.fullscreenElement) document.exitFullscreen();
        else frameRef.current?.requestFullscreen?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [roomOpen]);

  // Show what's on stage in the browser tab.
  useEffect(() => {
    const base = 'lex-karaoke | Local Karaoke';
    document.title = current ? `${playerState === 'playing' ? '▶' : '❚❚'} ${decodeEntities(current.title)} · lex-karaoke` : base;
    return () => { document.title = base; };
  }, [current?.title, playerState]); // eslint-disable-line react-hooks/exhaustive-deps

  async function createRoom(event: React.FormEvent) {
    event.preventDefault();
    if (!hostPin) { setPinError('Please enter the host PIN.'); return; }
    setStarting(true); setPinError('');
    const data = await apiCall<{ id?: string; token?: string; joinUrl?: string }>('/api/session/create', { pin: hostPin });
    setStarting(false);
    if (data.error || !data.id || !data.token) { setPinError(data.error || 'Could not create session.'); return; }
    localStorage.setItem(hostStorageKey, JSON.stringify({ sessionId: data.id, token: data.token }));
    setHostToken(data.token); setJoinUrl(data.joinUrl || `${window.location.origin}/join/${data.id}`); setSessionId(data.id);
    setHostPin('');
  }

  function play() {
    if (current) {
      if (playerError) loadVideo(current.videoId, true); // retry after an error
      else if (loadedVideoRef.current === current.videoId) playerRef.current?.playVideo();
      else loadVideo(current.videoId);
    } else if (queue.length) skip();
  }
  const playRef = useRef(play);
  playRef.current = play;

  async function setGuestControls(enabled: boolean) {
    const reply = await apiCall('/api/host/settings', { sessionId, token: hostToken, guestControls: enabled });
    showToast(reply.error || (enabled ? 'Phones can control playback.' : 'Phone controls locked.'));
    refresh();
  }

  async function addSong(song: Song) {
    const reply = await apiCall('/api/queue/add', { sessionId, song, token: hostToken });
    if (reply.error) { toast.show(reply.error); return false; }
    toast.show(`Added “${decodeEntities(song.title)}”`);
    refresh();
    return true;
  }

  async function removeItem(item: QueueItem, isCurrent = false) {
    if (isCurrent && !window.confirm(`Stop and remove “${decodeEntities(item.title)}”?`)) return;
    const reply = await apiCall('/api/queue/remove', { sessionId, itemId: item.id, token: hostToken });
    if (reply.error) { toast.show(reply.error); return; }
    if (isCurrent) await skip();
    else refresh();
  }

  async function clearQueue() {
    if (!queue.length || !window.confirm(`Remove all ${queue.length} queued songs? The current song keeps playing.`)) return;
    const reply = await apiCall('/api/host/clear', { sessionId, token: hostToken });
    toast.show(reply.error || 'Queue cleared.');
    refresh();
  }

  async function closeSession() {
    if (!window.confirm('End this session for everyone? Guests will be disconnected and the queue cleared.')) return;
    const reply = await apiCall('/api/host/close', { sessionId, token: hostToken });
    if (reply.error) { toast.show(reply.error); return; }
    playerRef.current?.stopVideo();
    endRoom('Session ended.');
  }

  async function copyLink() {
    try { await navigator.clipboard.writeText(joinUrl); setCopied(true); setTimeout(() => setCopied(false), 1800); }
    catch { window.prompt('Copy this link:', joinUrl); }
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else frameRef.current?.requestFullscreen?.();
  }

  const resumeUrl = () => (sessionId && hostToken ? `${window.location.origin}/#resume=${sessionId}.${hostToken}` : `${window.location.origin}/`);
  async function copyResumeLink() {
    try { await navigator.clipboard.writeText(resumeUrl()); showToast('Link copied. Paste it into Chrome or Edge.'); }
    catch { window.prompt('Copy this link into Chrome or Edge:', resumeUrl()); }
  }
  const browserBanner = embeddedBrowser && <div className="browser-banner" role="alert">
    <div>
      <strong>This is VS Code’s built-in browser, and it can’t play YouTube videos.</strong>
      <span>Open the host screen in Chrome or Edge instead. {sessionId ? 'Your room and queue come with you, and phones stay connected.' : ''}</span>
    </div>
    <div className="browser-banner-actions">
      <a className="button button-lime" href={resumeUrl()} target="_blank" rel="noreferrer" onClick={(e) => { e.currentTarget.href = resumeUrl(); }}>Open in your browser</a>
      <button className="button button-outline" onClick={copyResumeLink}><Copy size={15} /> Copy link</button>
    </div>
  </div>;

  const header = <header className="host-header">
    <a className="brand" href="/"><BrandMark /><span>lex-karaoke</span></a>
    <div className="header-meta">
      {snapshot && <span className="session-chip"><span className="live-pip" /> ROOM {snapshot.sessionId.slice(0, 6).toUpperCase()}</span>}
      <span className={`connection ${serviceReady && online ? 'is-online' : ''}`}><span />{serviceReady === null ? 'Checking…' : !serviceReady ? 'Server not configured' : online ? 'Connected' : 'Reconnecting…'}</span>
    </div>
  </header>;

  if (!sessionId || !snapshot) return <main className="host-shell">
    {header}
    {browserBanner}
    <section className="welcome-stage">
      <div className="welcome-copy">
        <div className="eyebrow"><Disc3 size={14} /> YOUR LIVING ROOM, ON STAGE</div>
        <h1>Make a night<br />of <em>every</em> song.</h1>
        <p>Start a room, put this screen on the TV, and let everyone build the setlist from their phones.</p>
        {sessionId && !snapshot ? <div className="pin-card"><div className="inline-state"><LoaderCircle size={17} className="spin" /> Opening your room…</div></div> :
          <form className="pin-card" onSubmit={createRoom}>
            <div className="pin-title"><span className="pin-eyebrow">HOST PIN</span><span className="pin-label">Enter the PIN to start</span></div>
            <div className="pin-fields">
              <input type="password" inputMode="numeric" placeholder="••••" value={hostPin} onChange={(e) => setHostPin(e.target.value)} autoComplete="off" aria-label="Host PIN" />
              <button className="button button-lime" disabled={!serviceReady || !hostPin || starting}>{starting ? <LoaderCircle size={17} className="spin" /> : <Mic2 size={17} />} Start session</button>
            </div>
            {pinError && <p className="notice" role="alert">{pinError}</p>}
            {serviceReady === false && <p className="notice" role="status">The server isn’t configured yet. Set the Supabase keys in <code>.env</code> and restart.</p>}
          </form>}
        <ol className="how-it-works">
          <li><span>1</span>Start a session</li>
          <li><span>2</span>Guests scan the QR</li>
          <li><span>3</span>Everyone queues songs</li>
        </ol>
      </div>
      <div className="welcome-art" aria-hidden="true"><div className="art-ring ring-one" /><div className="art-ring ring-two" /><div className="mic-graphic"><Mic2 size={74} strokeWidth={1.15} /></div><span className="art-note note-one">♪</span><span className="art-note note-two">♫</span></div>
    </section>
    {toast.message && <div className="toast" role="status">{toast.message}<button onClick={toast.clear} aria-label="Dismiss"><X size={15} /></button></div>}
  </main>;

  const isPlaying = playerState === 'playing' || playerState === 'buffering';

  return <main className="host-shell">
    {header}
    {browserBanner}
    <div className="dashboard-title">
      <div><div className="eyebrow">THE HOST BOOTH</div><h1>Tonight’s set</h1></div>
      <div className="dashboard-actions">
        <button className="button button-outline" onClick={() => setQrOpen(true)}><QrCode size={16} /> Show QR</button>
        <button className="button button-outline button-danger" onClick={closeSession}><X size={16} /> End session</button>
      </div>
    </div>

    <div className="dashboard-grid">
      <section className="player-column">
        <div className="player-frame" ref={frameRef}>
          <div ref={playerNodeRef} className="youtube-player" />
          {current && isPlaying && !playerError && <div className="stage-overlay">
            <div className="singer-tag"><Mic2 size={14} /> {current.guestName}</div>
            {upNext && <div className="next-tag"><span>UP NEXT</span><strong>{decodeEntities(upNext.title)}</strong><em>{upNext.guestName}</em></div>}
          </div>}
          {current && playerError && <div className="player-error" role="alert">
            <strong>Can’t play “{playerError.title}”</strong>
            <p>{playerError.text}. <span>(YouTube error {playerError.code})</span></p>
            <div className="player-error-actions">
              <button className="button button-lime" onClick={play}><Play size={16} fill="currentColor" /> Try again</button>
              <button className="button button-outline" onClick={() => skip()}><SkipForward size={16} /> Skip song</button>
            </div>
            {playerError.code === 153 && <small>Try another browser (Chrome or Edge) or turn off privacy or ad-blocking extensions for this site.</small>}
            {playerError.code === 5 && <ul className="player-error-tips">
              <li>Turn off ad-blockers and privacy extensions for <strong>localhost</strong>, then refresh this page. They are the most common cause.</li>
              <li>Close any other tabs running this app, then press <strong>Ctrl + Shift + R</strong>.</li>
              <li>Still failing? Try Chrome or Edge, or turn graphics acceleration on/off in the browser settings.</li>
              <li><a href={`https://www.youtube.com/watch?v=${current.videoId}`} target="_blank" rel="noreferrer">Open this video on YouTube</a> in this browser. If it fails there too, the problem is the browser.</li>
            </ul>}
          </div>}
          {!current && <div className="player-placeholder">
            {qrData && <img className="placeholder-qr" src={qrData} alt="QR code to join" />}
            <span>THE STAGE IS YOURS</span>
            <strong>{queue.length ? `${queue.length} song${queue.length > 1 ? 's' : ''} ready` : 'Scan to add the first song'}</strong>
            {queue.length ? <button className="button button-lime" onClick={play}><Play size={16} fill="currentColor" /> Start the set</button> : <p>Point a phone camera at the code to join.</p>}
          </div>}
        </div>

        <div className="current-track">
          <div className="track-status"><span className={isPlaying ? 'playing-dot' : 'paused-dot'} />{!current ? 'IDLE' : playerState === 'buffering' ? 'LOADING' : isPlaying ? 'NOW PLAYING' : 'PAUSED'}</div>
          <div className="track-info">
            <strong>{current ? decodeEntities(current.title) : 'Nothing on stage'}</strong>
            <span>{current ? `${current.guestName}’s pick` : queue.length ? `Next: ${decodeEntities(queue[0].title)}` : 'Waiting for requests'}</span>
          </div>
          <div className="player-controls">
            {isPlaying
              ? <button className="control-button primary-control" title="Pause (Space)" aria-label="Pause" onClick={() => playerRef.current?.pauseVideo()}><Pause size={18} fill="currentColor" /></button>
              : <button className="control-button primary-control" title={current ? 'Play (Space)' : 'Start next song (Space)'} aria-label="Play" onClick={play} disabled={!current && !queue.length}><Play size={18} fill="currentColor" /></button>}
            <button className="control-button" title="Next song (N)" aria-label="Next song" onClick={() => skip()} disabled={!current && !queue.length}><SkipForward size={18} /></button>
            <button className="control-button" title="Fullscreen TV mode (F)" aria-label="Fullscreen" onClick={toggleFullscreen}><Maximize2 size={17} /></button>
          </div>
        </div>

        {needsClick && <button className="activation-banner" onClick={() => setNeedsClick(false)}>
          <Play size={16} fill="currentColor" /> Click here once so songs can autoplay and phones can control playback.
        </button>}

        <div className="phone-controls-row">
          <Smartphone size={16} />
          <div>
            <strong>Phone controls</strong>
            <span>{snapshot.controls?.guestControls === false ? 'Locked. Only this screen can play, pause or skip.' : 'Guests can play, pause, stop and skip from their phones.'}</span>
          </div>
          {<label className="switch">
            <input type="checkbox" checked={snapshot.controls?.guestControls !== false} onChange={(e) => setGuestControls(e.target.checked)} aria-label="Allow phones to control playback" />
            <span />
          </label>}
        </div>

        <section className="search-section host-search">
          <div className="section-heading"><div><span className="eyebrow">ADD A SONG</span><h2>Search YouTube</h2></div><span className="search-count">{queue.length} in line</span></div>
          <SearchPanel sessionId={sessionId} queuedIds={queuedIds} onAdd={addSong} />
        </section>
      </section>

      <aside className="right-column">
        <section className="invite-panel">
          <div className="invite-copy">
            <div className="eyebrow"><Smartphone size={13} /> JOIN FROM YOUR PHONE</div>
            <strong>Pass the mic.</strong>
            <span>Scan with your camera. Same Wi-Fi as this screen.</span>
            <button className="join-address" onClick={copyLink} title="Copy join link">{copied ? <Check size={12} /> : <Copy size={12} />}<span>{joinUrl.replace(/^https?:\/\//, '')}</span></button>
          </div>
          <button className="qr-button" onClick={() => setQrOpen(true)} aria-label="Enlarge QR code">
            {qrData ? <img className="qr-image" src={qrData} alt="QR code to join this karaoke session" /> : <div className="qr-loading"><LoaderCircle size={20} className="spin" /></div>}
          </button>
        </section>

        <section className="queue-panel">
          <div className="queue-heading">
            <div><div className="eyebrow"><ListMusic size={13} /> THE SETLIST</div><h2>Up next <span>{queue.length}</span></h2></div>
            <button className="icon-button clear-button" title="Clear queued songs" aria-label="Clear queued songs" onClick={clearQueue} disabled={!queue.length}><Trash2 size={16} /></button>
          </div>
          {current && <div className="now-playing-row">
            <Thumb src={current.thumbnail} />
            <div><span>ON STAGE</span><strong>{decodeEntities(current.title)}</strong><small>{current.guestName}’s pick</small></div>
            <PlayingBars paused={!isPlaying} />
            <button className="remove-button" onClick={() => removeItem(current, true)} title="Remove current song" aria-label="Remove current song"><X size={16} /></button>
          </div>}
          {queue.length ? <ol className="host-queue-list">{queue.map((item, index) => <li key={item.id} className={`queue-row ${index === 0 ? 'is-next' : ''}`}>
            <span className="queue-position">{index === 0 ? 'NEXT' : String(index + 1).padStart(2, '0')}</span>
            <Thumb src={item.thumbnail} />
            <div className="queue-copy"><strong>{decodeEntities(item.title)}</strong><span>{item.guestName}</span></div>
            <button className="remove-button" onClick={() => removeItem(item)} aria-label={`Remove ${item.title}`} title="Remove from queue"><X size={16} /></button>
          </li>)}</ol> : !current && <div className="queue-empty"><ListMusic size={22} /><span>The queue is clear</span><small>Requests from phones appear here instantly.</small></div>}
        </section>

        {isLocalAddress(joinUrl) && <details className="troubleshoot-panel">
          <summary>Phones can’t connect? <ChevronDown size={14} /></summary>
          <ul className="troubleshoot-list">
            <li>Connect the phone to the <strong>same Wi-Fi</strong> as this computer (turn off mobile data).</li>
            <li>Open this exact address on the phone: <code>{joinUrl}</code></li>
            <li>Allow <strong>Node.js</strong> through Windows Firewall on <strong>Private networks</strong>.</li>
            <li>If the address is wrong, set <code>LAN_HOST</code> in <code>.env</code> to this PC’s IPv4 (e.g. <code>192.168.1.51</code>) and restart.</li>
          </ul>
        </details>}
      </aside>
    </div>

    {qrOpen && <div className="qr-modal" role="dialog" aria-label="Join QR code" onClick={() => setQrOpen(false)}>
      <div className="qr-modal-card" onClick={(e) => e.stopPropagation()}>
        <button className="qr-modal-close" onClick={() => setQrOpen(false)} aria-label="Close"><X size={20} /></button>
        <div className="eyebrow"><Smartphone size={14} /> SCAN TO JOIN</div>
        <h2>Grab your phone</h2>
        {qrData && <img src={qrData} alt="QR code to join this karaoke session" />}
        <code>{joinUrl.replace(/^https?:\/\//, '')}</code>
      </div>
    </div>}

    {toast.message && <div className="toast" role="status">{toast.message}<button onClick={toast.clear} aria-label="Dismiss"><X size={15} /></button></div>}
  </main>;
}

/** True for localhost, private LAN IPs and .local names, where the firewall/Wi-Fi tips apply. */
function isLocalAddress(url: string) {
  try {
    const host = new URL(url).hostname;
    return /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || host.endsWith('.local');
  } catch { return false; }
}
