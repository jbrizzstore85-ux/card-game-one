// Party / multiplayer bertahap:
// Tahap 1: Auth anonymous + profil Firestore (firebase.js)
// Tahap 2: Room code + lobby realtime (file ini)
// Tahap 3: Sinkronisasi state game, host yang pegang deck
// Tahap 4: Validasi aksi, timer, ONE!/TANGKAP! realtime
// Tahap 5: Reconnect + bot ambil alih pemain AFK
// Tahap 6: Quick matchmaking
import { firebaseReady } from './firebase.js';

export const makeRoomCode = () =>
  Math.random().toString(36).slice(2, 8).toUpperCase();

export async function createRoom(hostName, settings) {
  const code = makeRoomCode();
  if (!firebaseReady) {
    const room = { code, host: hostName, players: [hostName], settings, status: 'waiting', local: true };
    localStorage.setItem('cgo-room-' + code, JSON.stringify(room));
    return room;
  }
  const { initFirebase } = await import('./firebase.js');
  const { ref, set } = await import('firebase/database');
  const fb = await initFirebase();
  if (!fb.rtdb) throw new Error('Realtime Database belum aktif: isi databaseURL di src/firebase.js');
  const room = { code, host: hostName, hostUid: fb.uid, settings, status: 'waiting', createdAt: Date.now() };
  await set(ref(fb.rtdb, 'rooms/' + code), room);
  await set(ref(fb.rtdb, `rooms/${code}/players/${fb.uid}`), { name: hostName, joinedAt: Date.now(), online: true });
  return room;
}

export async function joinRoom(code, playerName) {
  code = code.trim().toUpperCase();
  if (!firebaseReady) {
    const raw = localStorage.getItem('cgo-room-' + code);
    if (!raw) throw new Error('Room tidak ditemukan (mode lokal: room hanya ada di browser ini)');
    const room = JSON.parse(raw);
    if (!room.players.includes(playerName)) room.players.push(playerName);
    localStorage.setItem('cgo-room-' + code, JSON.stringify(room));
    return room;
  }
  const { initFirebase } = await import('./firebase.js');
  const { ref, get, set } = await import('firebase/database');
  const fb = await initFirebase();
  if (!fb.rtdb) throw new Error('Realtime Database belum aktif: isi databaseURL di src/firebase.js');
  const snap = await get(ref(fb.rtdb, 'rooms/' + code));
  if (!snap.exists()) throw new Error('Room tidak ditemukan');
  await set(ref(fb.rtdb, `rooms/${code}/players/${fb.uid}`), { name: playerName, joinedAt: Date.now(), online: true });
  return { code, ...snap.val() };
}
