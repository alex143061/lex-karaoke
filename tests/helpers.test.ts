import assert from 'node:assert/strict';
import test from 'node:test';
import { buildJoinUrl } from '../lib/join-url';
import { missingColumn } from '../lib/phone-controls';

test('join links keep public and LAN addresses as they are', () => {
  assert.equal(buildJoinUrl('https://lex-karaoke.vercel.app/api/session/create', 'abc'), 'https://lex-karaoke.vercel.app/join/abc');
  assert.equal(buildJoinUrl('http://192.168.1.20:3000/api/session/create', 'abc'), 'http://192.168.1.20:3000/join/abc');
});

test('join links replace localhost with LAN_HOST so phones can reach them', () => {
  const previous = process.env.LAN_HOST;
  process.env.LAN_HOST = '192.168.1.50';
  try {
    assert.equal(buildJoinUrl('http://localhost:3000/api/session/create', 'abc'), 'http://192.168.1.50:3000/join/abc');
    assert.equal(buildJoinUrl('http://127.0.0.1:3000/x', 'abc'), 'http://192.168.1.50:3000/join/abc');
  } finally {
    if (previous === undefined) delete process.env.LAN_HOST; else process.env.LAN_HOST = previous;
  }
});

test('recognises "column does not exist" errors from Postgres and PostgREST', () => {
  assert.equal(missingColumn({ code: '42703', message: 'column karaoke_sessions.guest_controls does not exist' }), true);
  assert.equal(missingColumn({ code: 'PGRST204', message: "Could not find the 'remote_command' column" }), true);
  assert.equal(missingColumn({ code: '23505', message: 'duplicate key value' }), false);
  assert.equal(missingColumn(null), false);
});
