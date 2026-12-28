import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { createRoom, joinRoom } from './multiplayer.js';
import { firebaseReady, loadCloudProfile, saveCloudProfile, claimUsername, loadLeaderboard } from './firebase.js';

const VERSION = '0.1.1';
const COLORS = ['red', 'yellow', 'green', 'blue'];
const NAMES = ['Kamu', 'Bot Raka', 'Bot Sinta', 'Bot Dimas'];
const SHOP = [
  { id: 'theme-green', type: 'theme', name: 'Meja Hijau Klasik', price: 0, value: '#0b3d2e' },
  { id: 'theme-blue', type: 'theme', name: 'Biru Kasino', price: 150, value: '#123a6d' },
  { id: 'theme-red', type: 'theme', name: 'Merah Beludru', price: 200, value: '#5c1220' },
  { id: 'theme-neon', type: 'theme', name: 'Hitam Neon', price: 350, value: '#0a0a12' },
  { id: 'theme-wood', type: 'theme', name: 'Kayu Hangat', price: 250, value: '#5a3a1e' },
  { id: 'back-one', type: 'back', name: 'Punggung ONE Merah', price: 0, value: 'ONE' },
  { id: 'back-star', type: 'back', name: 'Punggung Bintang', price: 180, value: '★' },
  { id: 'back-bolt', type: 'back', name: 'Punggung Petir', price: 220, value: '⚡' },
  { id: 'fx-wild', type: 'fx', name: 'Efek Ledakan Wild +4', price: 300, value: '💥' },
  { id: 'avatar-cat', type: 'avatar', name: 'Avatar Kucing', price: 100, value: '🐱' },
  { id: 'avatar-dragon', type: 'avatar', name: 'Avatar Naga', price: 400, value: '🐉' },
  { id: 'frame-gold', type: 'frame', name: 'Frame Emas', price: 500, value: 'gold' },
];
const MISSIONS = [
  { id: 'm-skip', text: 'Mainkan 5 kartu Skip', goal: 5, reward: 60 },
  { id: 'm-catch', text: 'Tangkap bot lupa ONE! 1 kali', goal: 1, reward: 50 },
  { id: 'm-win', text: 'Menangkan 1 ronde', goal: 1, reward: 80 },
];
const ACHIEVEMENTS = [
  { id: 'first-win', name: 'Kemenangan Pertama', reward: 50 },
  { id: 'comeback', name: 'Comeback dari 10+ kartu', reward: 150 },
  { id: 'bluffer', name: 'Bluffer: lolos tantangan Wild +4', reward: 100 },
  { id: 'detective', name: 'Detective: 5x menangkap lupa ONE!', reward: 200 },
  { id: 'rich', name: 'Kolektor 1000 koin', reward: 100 },
];
let uid = 0;
const card = (color, kind, value = null) => ({ id: ++uid, color, kind, value });
function buildDeck() {
  const d = [];
  for (const c of COLORS) {
    d.push(card(c, 'num', 0));
    for (let n = 1; n <= 9; n++) d.push(card(c, 'num', n), card(c, 'num', n));
    for (const k of ['skip', 'reverse', 'draw2']) d.push(card(c, k), card(c, k));
  }
  for (let i = 0; i < 4; i++) d.push(card('wild', 'wild'), card('wild', 'wild4'));
  return shuffle(d);
}
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const label = c => c.kind === 'num' ? c.value : { skip: '⊘', reverse: '⇄', draw2: '+2', wild: 'WILD', wild4: '+4' }[c.kind];
const points = c => c.kind === 'num' ? c.value : (c.kind === 'wild' || c.kind === 'wild4') ? 50 : 20;
const load = (k, fb) => { try { return JSON.parse(localStorage.getItem(k)) ?? fb; } catch { return fb; } };

export default function App() {
  const [tab, setTab] = useState('play');
  const [profile, setProfile] = useState(() => load('cgo-profile', null));
  const [nameInput, setNameInput] = useState('');
  const [avatarColor, setAvatarColor] = useState('red');
  const [settings, setSettings] = useState(() => load('cgo-settings', { sound: true, vibration: true, animations: true, showLog: true, target: 500, timer: 300, sort: 'none' }));
  const [updateNotif, setUpdateNotif] = useState(() => localStorage.getItem('cgo-seen-version') !== VERSION);
  // match setup
  const [target, setTarget] = useState(settings.target);
  const [timerSec, setTimerSec] = useState(settings.timer);
  const [house, setHouse] = useState({ stack: false, jumpIn: false, sevenZero: false, drawUntil: false });
  // game state
  const [phase, setPhase] = useState('menu'); // menu|dice|shuffle|playing|wild|swap|catch|timeout|roundEnd|matchEnd
  const [hands, setHands] = useState([[], [], [], []]);
  const [deck, setDeck] = useState([]);
  const [discard, setDiscard] = useState(null);
  const [color, setColor] = useState('red');
  const [turn, setTurn] = useState(0);
  const [dir, setDir] = useState(1);
  const [pending, setPending] = useState(0);
  const [scores, setScores] = useState([0, 0, 0, 0]);
  const [log, setLog] = useState([]);
  const [dice, setDice] = useState([0, 0, 0, 0]);
  const [timeLeft, setTimeLeft] = useState(timerSec);
  const [pauseLeft, setPauseLeft] = useState(5);
  const [catchTarget, setCatchTarget] = useState(null);
  const [oneArmed, setOneArmed] = useState(false);
  const [sortMode, setSortMode] = useState(settings.sort);
  const [room, setRoom] = useState(null);
  const [roomCode, setRoomCode] = useState('');
  const [msg, setMsg] = useState('');
  const [fbStatus, setFbStatus] = useState(firebaseReady ? 'Menghubungkan Firebase…' : 'Mode lokal');
  const [board, setBoard] = useState(null);
  const stateRef = useRef({});
  stateRef.current = { hands, deck, discard, color, turn, dir, pending, phase, house };
  const maxHand = useRef(7);
  const roundStart = useRef(Date.now());

  const saveProfile = p => { setProfile(p); localStorage.setItem('cgo-profile', JSON.stringify(p)); if (firebaseReady) saveCloudProfile(p).then(() => setFbStatus('Tersimpan di Firebase ✓')).catch(e => setFbStatus('Firebase error: ' + (e.code || e.message))); };
  useEffect(() => { if (!firebaseReady) return; (async () => { try {
    const cloud = await loadCloudProfile();
    if (cloud && cloud.name) { const { uid: _u, updatedAt: _t, ...p } = cloud; setProfile(p); localStorage.setItem('cgo-profile', JSON.stringify(p)); }
    else { const local = load('cgo-profile', null); if (local) await saveCloudProfile(local); }
    setFbStatus('Terhubung Firebase ✓'); setBoard(await loadLeaderboard());
  } catch (e) { setFbStatus('Firebase error: ' + (e.code || e.message)); } })(); }, []);
  const saveSettings = s => { setSettings(s); localStorage.setItem('cgo-settings', JSON.stringify(s)); };
  const addLog = t => setLog(l => [t, ...l].slice(0, 5));
  const buzz = () => settings.vibration && navigator.vibrate?.(40);
  function sfx(kind) {
    if (!settings.sound) return;
    try {
      const ctx = sfx.ctx ||= new (window.AudioContext || window.webkitAudioContext)();
      const notes = { click: [600], play: [500, 750], draw: [300, 250], skip: [900, 500], reverse: [400, 800], plus: [200, 200, 350], wild: [523, 659, 784, 1046], one: [880, 1174], catch: [1200, 800, 1200], win: [523, 659, 784, 1046, 1318], lose: [400, 350, 300, 200], dice: [700, 500, 900], shuffle: [250, 350, 300, 450], tick: [1000] }[kind] || [500];
      notes.forEach((f, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; o.type = 'triangle'; g.gain.setValueAtTime(.12, ctx.currentTime + i * .09); g.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + i * .09 + .15); o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + i * .09); o.stop(ctx.currentTime + i * .09 + .16); });
    } catch {}
  }
  function rewardPlayer({ coins = 0, xp = 0, stat = null, mission = null, achievement = null }) {
    if (!profile) return;
    const p = { ...profile, coins: profile.coins + coins, xp: profile.xp + xp, stats: { ...profile.stats }, missions: { ...profile.missions }, achievements: [...profile.achievements], claimed: [...profile.claimed] };
    if (stat) p.stats[stat] = (p.stats[stat] || 0) + 1;
    if (mission) p.missions[mission] = (p.missions[mission] || 0) + 1;
    if (achievement && !p.achievements.includes(achievement)) { p.achievements.push(achievement); const a = ACHIEVEMENTS.find(x => x.id === achievement); if (a) { p.coins += a.reward; addLog(`🏆 Achievement: ${a.name} (+${a.reward} koin)`); } }
    if (p.coins >= 1000 && !p.achievements.includes('rich')) p.achievements.push('rich');
    saveProfile(p);
  }
  async function createAccount() {
    const name = nameInput.trim();
    if (name.length < 2) return setMsg('Username minimal 2 karakter');
    try {
      if (firebaseReady && !(await claimUsername(name))) return setMsg('Username sudah dipakai pemain lain');
    } catch (e) { return setMsg('Firebase error: ' + (e.code || e.message)); }
    saveProfile({ name, avatarColor, coins: 100, xp: 0, owned: ['theme-green', 'back-one'], equipped: { theme: 'theme-green', back: 'back-one', avatar: '', frame: '', fx: '' }, stats: { wins: 0, rounds: 0, catches: 0, challengeWin: 0, challengeTotal: 0, fastestWin: null }, missions: {}, missionsClaimed: [], achievements: [], claimed: [], streak: 0, lastDaily: '' });
    sfx('win');
  }
  function claimDaily() {
    const today = new Date().toDateString();
    if (!profile || profile.lastDaily === today) return;
    const yesterday = new Date(Date.now() - 864e5).toDateString();
    const streak = profile.lastDaily === yesterday ? (profile.streak % 7) + 1 : 1;
    const coins = [30, 40, 50, 70, 90, 120, 250][streak - 1];
    saveProfile({ ...profile, streak, lastDaily: today, coins: profile.coins + coins });
    setMsg(`Daily streak hari ${streak}: +${coins} koin`); sfx('win');
  }
  // ---- game core ----
  const playable = (c, s = stateRef.current) => {
    if (s.pending > 0 && s.house.stack) return c.kind === 'draw2' || c.kind === 'wild4';
    return c.color === 'wild' || c.color === s.color || (s.discard && ((c.kind === 'num' && s.discard.kind === 'num' && c.value === s.discard.value) || (c.kind !== 'num' && c.kind === s.discard.kind)));
  };
  function drawCards(s, player, n) {
    let d = [...s.deck], h = s.hands.map(x => [...x]);
    for (let i = 0; i < n; i++) { if (!d.length) d = buildDeck(); h[player].push(d.pop()); }
    return { ...s, deck: d, hands: h };
  }
  const nextIdx = (s, from, steps = 1) => (from + s.dir * steps + 8) % 4;
  function startMatch() { setScores([0, 0, 0, 0]); startRound(); }
  function startRound() {
    sfx('dice'); setPhase('dice');
    const roll = () => setDice([0, 0, 0, 0].map(() => 1 + Math.floor(Math.random() * 6)));
    roll(); const iv = setInterval(roll, 120);
    setTimeout(() => {
      clearInterval(iv);
      const final = [0, 0, 0, 0].map(() => 1 + Math.floor(Math.random() * 6));
      setDice(final);
      const starter = final.indexOf(Math.max(...final));
      addLog(`🎲 Dadu: ${final.join(', ')} — ${NAMES[starter]} mulai duluan`);
      setPhase('shuffle'); sfx('shuffle');
      setTimeout(() => {
        let d = buildDeck(); const h = [[], [], [], []];
        for (let i = 0; i < 7; i++) for (let p = 0; p < 4; p++) h[p].push(d.pop());
        let top = d.pop(); while (top.color === 'wild') { d.unshift(top); top = d.pop(); }
        maxHand.current = 7; roundStart.current = Date.now();
        setHands(h); setDeck(d); setDiscard(top); setColor(top.color); setDir(1); setPending(0);
        setTurn(starter); setTimeLeft(timerSec); setOneArmed(false); setPhase('playing');
        addLog(`🃏 Kartu dibagikan, kartu awal ${label(top)} ${top.color}`);
      }, settings.animations ? 1400 : 100);
    }, 1100);
  }
  function endRound(winner, s) {
    const gained = s.hands.reduce((sum, h, i) => i === winner ? sum : sum + h.reduce((a, c) => a + points(c), 0), 0);
    const ns = scores.map((v, i) => v + (i === winner ? gained : 0));
    setScores(ns); addLog(`🏁 ${NAMES[winner]} menang ronde (+${gained} poin)`);
    if (winner === 0) {
      const secs = Math.round((Date.now() - roundStart.current) / 1000);
      const fastBonus = timerSec <= 60 ? 30 : timerSec <= 300 ? 10 : 0;
      rewardPlayer({ coins: 50, xp: 40 + fastBonus, stat: 'wins', mission: 'm-win', achievement: maxHand.current >= 10 ? 'comeback' : 'first-win' });
      if (profile && (!profile.stats.fastestWin || secs < profile.stats.fastestWin)) saveProfile({ ...profile, stats: { ...profile.stats, fastestWin: secs } });
      sfx('win');
    } else sfx('lose');
    rewardPlayer({ stat: 'rounds' });
    setPhase(target === 0 || ns[winner] >= target ? 'matchEnd' : 'roundEnd');
  }
  function finishTurn(s, player, played) {
    setHands(s.hands); setDeck(s.deck); setDiscard(s.discard); setColor(s.color); setDir(s.dir); setPending(s.pending);
    maxHand.current = Math.max(maxHand.current, s.hands[0].length);
    if (s.hands[player].length === 0) return endRound(player, s);
    if (s.hands[player].length === 1) {
      if (player === 0) { if (!oneArmed) { addLog('😱 Kamu lupa bilang ONE! Bot menangkapmu, +2 kartu'); s = drawCards(s, 0, 2); setHands(s.hands); setDeck(s.deck); } else addLog('📣 ONE!'); }
      else if (Math.random() < 0.15) { setCatchTarget(player); setPhase('catch'); addLog(`👀 ${NAMES[player]} sisa 1 kartu... dia lupa bilang ONE?`); setTimeout(() => { setPhase(p => p === 'catch' ? 'playing' : p); setCatchTarget(null); }, 3000); }
      else addLog(`📣 ${NAMES[player]}: ONE!`);
    }
    setOneArmed(false); setTurn(s.nextTurn); setTimeLeft(timerSec);
    if (phase !== 'catch') setPhase('playing');
  }
  function playCard(player, c, chosenColor = null) {
    let s = { ...stateRef.current, hands: stateRef.current.hands.map(h => [...h]), deck: [...stateRef.current.deck] };
    if (c.kind === 'wild4' && s.hands[player].some(x => x.color === s.color)) { if (player === 0) setMsg('Wild +4 hanya boleh kalau tidak punya kartu warna aktif'); return false; }
    s.hands[player] = s.hands[player].filter(x => x.id !== c.id);
    s.discard = c; s.color = c.color === 'wild' ? (chosenColor || 'red') : c.color;
    addLog(`${NAMES[player]} buang ${label(c)}${c.color !== 'wild' ? ' ' + c.color : ' → ' + s.color}`);
    sfx(c.kind === 'wild' || c.kind === 'wild4' ? 'wild' : c.kind === 'skip' ? 'skip' : c.kind === 'reverse' ? 'reverse' : c.kind.includes('draw') || c.kind === 'wild4' ? 'plus' : 'play');
    if (player === 0 && c.kind === 'skip') rewardPlayer({ mission: 'm-skip' });
    let steps = 1;
    if (c.kind === 'skip') steps = 2;
    if (c.kind === 'reverse') { s.dir *= -1; steps = 1; }
    if (c.kind === 'draw2' || c.kind === 'wild4') {
      const amount = c.kind === 'draw2' ? 2 : 4;
      if (s.house.stack) { s.pending += amount; steps = 1; }
      else { const victim = nextIdx(s, player); s = drawCards(s, victim, amount); addLog(`${NAMES[victim]} ambil ${amount} kartu & kehilangan giliran`); steps = 2; }
    }
    if (s.house.sevenZero && c.kind === 'num' && c.value === 0) { s.hands = s.hands.map((_, i) => s.hands[(i - s.dir + 4) % 4]); addLog('🔄 Kartu 0: semua tangan bergeser'); }
    if (s.house.sevenZero && c.kind === 'num' && c.value === 7 && player !== 0) { const t = Math.floor(Math.random() * 4); [s.hands[player], s.hands[t]] = [s.hands[t], s.hands[player]]; addLog(`🔀 Kartu 7: ${NAMES[player]} tukar tangan dengan ${NAMES[t]}`); }
    s.nextTurn = nextIdx(s, player, steps);
    if (s.house.sevenZero && c.kind === 'num' && c.value === 7 && player === 0 && s.hands[0].length) {
      setHands(s.hands); setDeck(s.deck); setDiscard(s.discard); setColor(s.color); setPending(s.pending);
      stateRef.current = { ...s, phase: 'swap' }; setPhase('swap'); return true;
    }
    finishTurn(s, player, c); return true;
  }
  function humanPlay(c) {
    const s = stateRef.current;
    const jump = house.jumpIn && turn !== 0 && discard && c.color === discard.color && c.kind === discard.kind && c.value === discard.value;
    if (phase !== 'playing' || (turn !== 0 && !jump)) return;
    if (!playable(c) && !jump) return setMsg('Kartu itu tidak bisa dimainkan');
    if (jump) { addLog('⚡ Jump-In! Kamu potong giliran'); setTurn(0); stateRef.current = { ...s, turn: 0 }; }
    if (c.color === 'wild') { stateRef.current.pendingWild = c; setPhase('wild'); return; }
    playCard(0, c);
  }
  function humanDraw() {
    if (phase !== 'playing' || turn !== 0) return;
    let s = { ...stateRef.current };
    if (s.pending > 0) { s = drawCards(s, 0, s.pending); addLog(`Kamu ambil ${s.pending} kartu stack`); s = { ...s, pending: 0, nextTurn: nextIdx(s, 0) }; sfx('draw'); return finishTurn(s, 0); }
    let drawn;
    do { const before = s.hands[0].length; s = drawCards(s, 0, 1); drawn = s.hands[0][before]; } while (house.drawUntil && !playable(drawn, s));
    addLog('Kamu ambil kartu'); sfx('draw');
    setHands(s.hands); setDeck(s.deck); stateRef.current = s;
    if (!playable(drawn, s)) { s.nextTurn = nextIdx(s, 0); finishTurn(s, 0); }
    else setMsg('Kartu yang diambil bisa dimainkan, silakan buang atau lewati');
  }
  function passTurn() { const s = { ...stateRef.current, nextTurn: nextIdx(stateRef.current, 0) }; finishTurn(s, 0); }
  function catchBot() {
    if (catchTarget == null) return;
    let s = drawCards({ ...stateRef.current }, catchTarget, 2);
    setHands(s.hands); setDeck(s.deck); addLog(`🎯 Kena! ${NAMES[catchTarget]} +2 kartu, kamu +15 koin +10 XP`);
    rewardPlayer({ coins: 15, xp: 10, stat: 'catches', mission: 'm-catch', achievement: (profile?.stats.catches || 0) + 1 >= 5 ? 'detective' : null });
    sfx('catch'); buzz(); setCatchTarget(null); setPhase('playing');
  }
  // bot AI + timer
  useEffect(() => {
    if (phase !== 'playing' || turn === 0) return;
    const t = setTimeout(() => {
      const s = stateRef.current; const hand = s.hands[turn];
      const options = hand.filter(c => playable(c, s) && !(c.kind === 'wild4' && hand.some(x => x.color === s.color)));
      if (options.length) { const c = options[Math.floor(Math.random() * options.length)]; const col = COLORS.sort((a, b) => hand.filter(x => x.color === b).length - hand.filter(x => x.color === a).length)[0]; playCard(turn, c, col); }
      else if (s.pending > 0) { let ns = drawCards(s, turn, s.pending); addLog(`${NAMES[turn]} ambil ${s.pending} kartu stack`); ns = { ...ns, pending: 0, nextTurn: nextIdx(s, turn) }; sfx('draw'); finishTurn(ns, turn); }
      else { let ns = s, drawn; do { const b = ns.hands[turn].length; ns = drawCards(ns, turn, 1); drawn = ns.hands[turn][b]; } while (house.drawUntil && !playable(drawn, ns)); addLog(`${NAMES[turn]} ambil kartu`); sfx('draw'); if (playable(drawn, ns) && !(drawn.kind === 'wild4' && ns.hands[turn].some(x => x.color === ns.color))) { stateRef.current = ns; setHands(ns.hands); setDeck(ns.deck); playCard(turn, drawn, 'red'); } else { ns.nextTurn = nextIdx(ns, turn); finishTurn(ns, turn); } }
    }, 900);
    return () => clearTimeout(t);
  }, [phase, turn, hands]);
  useEffect(() => {
    if (phase !== 'playing') return;
    if (timeLeft <= 0) { setPhase('timeout'); setPauseLeft(5); addLog(`⏰ Waktu ${NAMES[turn]} habis, jeda 5 detik`); return; }
    const t = setTimeout(() => { setTimeLeft(v => v - 1); if (timeLeft <= 5) sfx('tick'); }, 1000);
    return () => clearTimeout(t);
  }, [phase, timeLeft, turn]);
  useEffect(() => {
    if (phase !== 'timeout') return;
    if (pauseLeft <= 0) { const s = { ...stateRef.current, nextTurn: nextIdx(stateRef.current, turn) }; setPhase('playing'); finishTurn(s, turn); return; }
    const t = setTimeout(() => setPauseLeft(v => v - 1), 1000); return () => clearTimeout(t);
  }, [phase, pauseLeft]);

  const sortedHand = useMemo(() => {
    const h = [...hands[0]];
    if (sortMode === 'color') h.sort((a, b) => a.color.localeCompare(b.color) || points(a) - points(b));
    if (sortMode === 'kind') h.sort((a, b) => a.kind.localeCompare(b.kind) || (a.value || 0) - (b.value || 0));
    return h;
  }, [hands, sortMode]);
  const theme = SHOP.find(i => i.id === profile?.equipped.theme)?.value || '#0b3d2e';
  const backLabel = SHOP.find(i => i.id === profile?.equipped.back)?.value || 'ONE';
  const leaderboard = board && board.length ? board : (profile ? [{ name: profile.name, xp: profile.xp, coins: profile.coins }] : []);
  const fmt = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const CardView = ({ c, onClick, small }) => <button className={`card ${c.color} ${small ? 'small' : ''} ${turn === 0 && phase === 'playing' && playable(c) ? 'playable' : ''}`} onClick={onClick}><span>{label(c)}</span></button>;

  if (!profile) return <div className="app pb-24 sm:pb-4" style={{ '--theme': theme }}><div className="panel center mt-10">
    <div className="flex justify-center -space-x-5 my-5" aria-hidden="true">{['red','yellow','green','blue'].map((c,i)=><span key={c} className={`card ${c} animate-[floaty_3.2s_ease-in-out_infinite]`} style={{transform:`rotate(${-14+i*9}deg)`,animationDelay:`${i*0.25}s`}}><span>{['7','⊘','+2','⇄'][i]}</span></span>)}</div><h1 className="text-4xl font-extrabold">Card Game One</h1><p>Buat account pengguna dulu bre</p>
    <input value={nameInput} onChange={e => setNameInput(e.target.value)} placeholder="Username" maxLength={24} />
    <div className="row">{['red', 'yellow', 'green', 'blue', 'purple', 'pink'].map(c => <button key={c} className={`dot ${c} ${avatarColor === c ? 'sel' : ''}`} onClick={() => setAvatarColor(c)} />)}</div>
    <button className="primary" onClick={createAccount}>Buat Account & Main</button>
    <p className="muted">{fbStatus}</p>
    {msg && <p className="error">{msg}</p>}
    <p className="version">! Card Game (Beta v{VERSION})</p></div></div>;

  return <div className="app pb-24 sm:pb-4" style={{ '--theme': theme }}>
    <header><b>🃏 Card Game One</b><span>{profile.equipped.avatar || profile.name[0].toUpperCase()} {profile.name} · Lv {1 + Math.floor(profile.xp / 200)} · 🪙 {profile.coins} · ⭐ {profile.xp} XP</span></header>
    {updateNotif && <div className="notif">🔔 Pembaruan Beta v{VERSION}: Pengaturan, notif update, fondasi Party & Firebase. <button onClick={() => { localStorage.setItem('cgo-seen-version', VERSION); setUpdateNotif(false); }}>Oke</button></div>}
    <nav className="fixed bottom-3 left-3 right-3 z-20 max-w-[860px] mx-auto bg-black/45 backdrop-blur-md border-2 border-white/15 rounded-full p-1.5 shadow-2xl sm:static sm:bg-transparent sm:border-0 sm:shadow-none sm:p-0">{[['play', '▶ Main'], ['account', '👤 Account'], ['board', '🏆 Leaderboard'], ['reward', '🎁 Reward'], ['shop', '🛒 Toko'], ['party', '👥 Party'], ['settings', '⚙ Pengaturan']].map(([k, v]) => <button key={k} className={tab === k ? 'sel' : ''} onClick={() => { setTab(k); sfx('click'); }}>{v}</button>)}</nav>
    {msg && <p className="toast" onClick={() => setMsg('')}>{msg}</p>}

    {tab === 'play' && <main>
      {phase === 'menu' || phase === 'matchEnd' ? <div className="panel">
        <div className="flex justify-center -space-x-6 mb-2" aria-hidden="true">{['red','yellow','green','blue'].map((c,i)=><span key={c} className={`card ${c} !w-14 !h-20 text-xl`} style={{transform:`rotate(${-16+i*10}deg)`}}><span>{['1','9','⊘','+4'][i]}</span></span>)}</div><h2 className="text-center">{phase === 'matchEnd' ? '🏆 Pertandingan selesai!' : 'Mode Basic — aturan official'}</h2>
        {phase === 'matchEnd' && <p>Skor akhir: {NAMES.map((n, i) => `${n} ${scores[i]}`).join(' · ')}</p>}
        <label>Durasi: <select value={target} onChange={e => setTarget(+e.target.value)}><option value={0}>Quick Match (1 ronde)</option><option value={100}>Target 100</option><option value={250}>Target 250</option><option value={500}>Target 500</option></select></label>
        <label>Timer giliran: <select value={timerSec} onChange={e => setTimerSec(+e.target.value)}><option value={15}>15 detik ⚡ bonus XP</option><option value={30}>30 detik ⚡ bonus XP</option><option value={60}>60 detik</option><option value={300}>5 menit</option></select></label>
        <h3>House Rules</h3>
        {[['stack', 'Stack +2/+4'], ['jumpIn', 'Jump-In kartu identik'], ['sevenZero', '7–0 tukar & geser tangan'], ['drawUntil', 'Draw Until Playable']].map(([k, v]) => <label key={k} className="check"><input type="checkbox" checked={house[k]} onChange={e => setHouse({ ...house, [k]: e.target.checked })} /> {v}</label>)}
        <button className="primary big" onClick={startMatch}>🎲 Lempar Dadu & Mulai</button>
      </div> : <>
        <div className="bots">{[1, 2, 3].map(i => <div key={i} className={`bot ${turn === i ? 'active' : ''}`}><b>{NAMES[i]}</b><span>{hands[i].map(c => <i key={c.id} className="mini-back">{backLabel}</i>)}</span><small>{hands[i].length} kartu · {scores[i]} poin</small></div>)}</div>
        <div className="table">
          {phase === 'dice' && <div className="overlay">🎲 {NAMES.map((n, i) => <div key={i}>{n}: <b className="dice">{dice[i]}</b></div>)}</div>}
          {phase === 'shuffle' && <div className="overlay shuffle">🃏 Mengocok & membagikan kartu...</div>}
          {phase === 'timeout' && <div className="overlay">⏰ Waktu habis! Jeda {pauseLeft} detik...</div>}
          <button className="card back" onClick={humanDraw}><span>{backLabel}</span><small>{deck.length}</small></button>
          {discard && <CardView c={discard} />}
          <div className="info"><b>Giliran: {NAMES[turn]}</b><span>Warna aktif: <i className={`dot ${color}`} /></span><span>⏱ {fmt(timeLeft)}</span>{pending > 0 && <span className="error">Stack: +{pending}</span>}<span>Skor kamu: {scores[0]}</span></div>
        </div>
        {phase === 'catch' && <button className="catch" onClick={catchBot}>🎯 TANGKAP! {NAMES[catchTarget]} lupa ONE!</button>}
        {phase === 'wild' && <div className="row center">{COLORS.map(c => <button key={c} className={`dot big-dot ${c}`} onClick={() => { setPhase('playing'); playCard(0, stateRef.current.pendingWild, c); }} />)}</div>}
        {phase === 'swap' && <div className="panel center">Kartu 7! Tukar tangan dengan: {[1, 2, 3].map(i => <button key={i} onClick={() => { const s = { ...stateRef.current, hands: stateRef.current.hands.map(h => [...h]) };[s.hands[0], s.hands[i]] = [s.hands[i], s.hands[0]]; s.nextTurn = nextIdx(s, 0); setPhase('playing'); finishTurn(s, 0); }}>{NAMES[i]}</button>)}</div>}
        {phase === 'roundEnd' && <div className="panel center"><h3>Ronde selesai</h3><p>{NAMES.map((n, i) => `${n} ${scores[i]}`).join(' · ')}</p><button className="primary" onClick={startRound}>Ronde Berikutnya 🎲</button></div>}
        <div className="row"><span>Sortir:</span>{[['none', 'Asli'], ['color', 'Warna'], ['kind', 'Jenis']].map(([k, v]) => <button key={k} className={sortMode === k ? 'sel' : ''} onClick={() => setSortMode(k)}>{v}</button>)}
          <button className={oneArmed ? 'sel' : ''} onClick={() => { setOneArmed(true); sfx('one'); }}>📣 ONE!</button>
          {turn === 0 && phase === 'playing' && <><button onClick={humanDraw}>Ambil Kartu</button><button onClick={passTurn}>Lewati</button></>}</div>
        <div className="hand">{sortedHand.map(c => <CardView key={c.id} c={c} onClick={() => humanPlay(c)} />)}</div>
        {settings.showLog && <div className="log">{log.map((l, i) => <div key={i}>{l}</div>)}</div>}
      </>}
    </main>}

    {tab === 'account' && <div className="panel"><h2>👤 {profile.name}</h2>
      <p>Level {1 + Math.floor(profile.xp / 200)} · {profile.xp} XP · 🪙 {profile.coins}</p>
      <p>Menang ronde: {profile.stats.wins} · Total ronde: {profile.stats.rounds} · Tangkap ONE!: {profile.stats.catches}</p>
      <p>Rasio tantangan Wild +4: {profile.stats.challengeTotal ? Math.round(100 * profile.stats.challengeWin / profile.stats.challengeTotal) : 0}% ({profile.stats.challengeWin}/{profile.stats.challengeTotal})</p>
      <p>Rekor menang tercepat: {profile.stats.fastestWin ? profile.stats.fastestWin + ' detik' : '-'}</p>
      <h3>Achievement</h3>{ACHIEVEMENTS.map(a => <div key={a.id}>{profile.achievements.includes(a.id) ? '🏆' : '🔒'} {a.name} (+{a.reward} 🪙)</div>)}
    </div>}
    {tab === 'board' && <div className="panel"><h2>🏆 Leaderboard</h2>{leaderboard.map((p, i) => <div key={p.name} className="lb"><span>#{i + 1} {p.name}</span><span>⭐ {p.xp} XP · 🪙 {p.coins}</span></div>)}</div>}
    {tab === 'reward' && <div className="panel"><h2>🎁 Reward</h2>
      <p>Daily streak: hari {profile.streak || 0}/7 — hadiah 30 → 40 → 50 → 70 → 90 → 120 → 250 🪙</p>
      <button className="primary" disabled={profile.lastDaily === new Date().toDateString()} onClick={claimDaily}>{profile.lastDaily === new Date().toDateString() ? 'Sudah claim hari ini' : 'Claim Daily Reward'}</button>
      <h3>Misi Harian</h3>{MISSIONS.map(m => { const done = (profile.missions[m.id] || 0) >= m.goal, claimed = profile.missionsClaimed.includes(m.id); return <div key={m.id} className="lb"><span>{m.text} ({Math.min(profile.missions[m.id] || 0, m.goal)}/{m.goal})</span><button disabled={!done || claimed} onClick={() => saveProfile({ ...profile, coins: profile.coins + m.reward, missionsClaimed: [...profile.missionsClaimed, m.id] })}>{claimed ? 'Sudah claim' : `Claim ${m.reward} 🪙`}</button></div>; })}
    </div>}
    {tab === 'shop' && <div className="panel"><h2>🛒 Toko Kosmetik · 🪙 {profile.coins}</h2><div className="grid">
      {SHOP.map(item => { const owned = profile.owned.includes(item.id), equipped = profile.equipped[item.type] === item.id || profile.equipped[item.type] === item.value; return <div key={item.id} className="shop-item"><b>{item.name}</b><small>{item.type}</small><button disabled={!owned && profile.coins < item.price} onClick={() => { if (!owned) saveProfile({ ...profile, coins: profile.coins - item.price, owned: [...profile.owned, item.id] }); else saveProfile({ ...profile, equipped: { ...profile.equipped, [item.type]: item.type === 'avatar' || item.type === 'frame' || item.type === 'fx' ? item.value : item.id } }); sfx('click'); }}>{equipped ? 'Dipakai ✓' : owned ? 'Pakai' : `${item.price} 🪙 Beli`}</button></div>; })}
    </div></div>}
    {tab === 'party' && <div className="panel"><h2>👥 Party</h2>
      <p className="muted">{fbStatus}. Party realtime butuh databaseURL di src/firebase.js (Realtime Database).</p>
      <button className="primary" onClick={async () => { try { setRoom(await createRoom(profile.name, { target, timerSec, house })); } catch (e) { setMsg(e.message); } }}>Buat Room</button>
      <div className="row"><input value={roomCode} onChange={e => setRoomCode(e.target.value)} placeholder="Kode room" /><button onClick={async () => { try { setRoom(await joinRoom(roomCode, profile.name)); } catch (e) { setMsg(e.message); } }}>Gabung</button></div>
      {room && <div><h3>Room {room.code}</h3><p>Host: {room.host}</p><p>Pemain: {(room.players || []).join(', ') || profile.name}</p><p className="muted">Bagikan kode ini ke teman. Sinkronisasi permainan menyusul di tahap multiplayer berikutnya.</p></div>}
    </div>}
    {tab === 'settings' && <div className="panel"><h2>⚙ Pengaturan</h2>
      {[['sound', 'Sound effect'], ['vibration', 'Getar'], ['animations', 'Animasi kocok kartu'], ['showLog', 'Tampilkan log aksi']].map(([k, v]) => <label key={k} className="check"><input type="checkbox" checked={settings[k]} onChange={e => saveSettings({ ...settings, [k]: e.target.checked })} /> {v}</label>)}
      <label>Target skor default: <select value={settings.target} onChange={e => { saveSettings({ ...settings, target: +e.target.value }); setTarget(+e.target.value); }}><option value={0}>Quick Match</option><option value={100}>100</option><option value={250}>250</option><option value={500}>500</option></select></label>
      <label>Timer default: <select value={settings.timer} onChange={e => { saveSettings({ ...settings, timer: +e.target.value }); setTimerSec(+e.target.value); }}><option value={15}>15 detik</option><option value={30}>30 detik</option><option value={60}>60 detik</option><option value={300}>5 menit</option></select></label>
      <label>Sortir default: <select value={settings.sort} onChange={e => { saveSettings({ ...settings, sort: e.target.value }); setSortMode(e.target.value); }}><option value="none">Asli</option><option value="color">Warna</option><option value="kind">Jenis</option></select></label>
      {updateNotif && <p>🔔 Ada pembaruan Beta v{VERSION}!</p>}
      <p className="version">! Card Game (Beta v{VERSION})</p>
    </div>}
  </div>;
}
