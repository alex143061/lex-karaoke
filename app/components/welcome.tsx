'use client';

import { ArrowUp } from 'lucide-react';
import Globe from './globe';

const verses = [
  { line: 'Scan the code.', note: 'Guests point a phone camera at the TV. There’s no app to install.' },
  { line: 'Queue your song.', note: 'Search YouTube from the couch and watch the lineup update live.' },
  { line: 'Grab the mic.', note: 'Your phone tells you when you’re next, and when you’re on.' },
];

const features = [
  { title: 'Every phone is a remote', text: 'Play, pause, stop or skip from wherever you’re sitting.' },
  { title: 'One lineup, always live', text: 'Everyone sees who’s singing and how many songs are left before their turn.' },
  { title: 'Made for the big screen', text: 'Press F for full screen, Space to pause and N for the next song.' },
  { title: 'The host has the last word', text: 'Lock the phone controls, pull a song or clear the queue at any time.' },
];

/** The host landing page. `children` is the PIN form, so the room logic stays in HostApp. */
export default function Welcome({ children }: { children: React.ReactNode }) {
  function toStart(event: React.MouseEvent) {
    event.preventDefault();
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
    document.querySelector<HTMLInputElement>('#start input')?.focus({ preventScroll: true });
  }

  return <>
    <Globe story />
    <section className="hero">
      <div className="hero-copy">
        <h1><span className="lyric lyric-intro">The world’s songs.<br />Your living room.</span></h1>
        <p>Start a room, put this screen on the TV, and let everyone build the setlist from their phones.</p>
        <div id="start">{children}</div>
      </div>
      <div className="globe-slot" data-globe="hero" />
    </section>

    <section className="song" aria-label="How it works">
      <div className="song-stage">
        <ol className="verses">{verses.map(({ line, note }) => <li key={line} className="verse">
          <h2><span className="lyric">{line}</span></h2>
          <p>{note}</p>
        </li>)}</ol>
        <div className="globe-slot" data-globe="song" />
      </div>
    </section>

    <section className="features" aria-label="What you get">
      <ul>{features.map(({ title, text }) => <li key={title} className="feature"><h3>{title}</h3><p>{text}</p></li>)}</ul>
    </section>

    <section className="encore">
      <h2><span className="lyric">The stage is yours.</span></h2>
      <a className="button button-primary button-big" href="#start" onClick={toStart}><ArrowUp size={18} /> Start a room</a>
      <div className="globe-slot" data-globe="encore" />
    </section>
  </>;
}
