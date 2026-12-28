export const firebaseConfig = {
  apiKey: "AIzaSyCy9Pn6eiSLv90QG7VpthQMqsbyHbxkTN8",
  authDomain: "card-game-one.firebaseapp.com",
  projectId: "card-game-one",
  databaseURL: "",
  storageBucket: "card-game-one.firebasestorage.app",
  messagingSenderId: "224072394828",
  appId: "1:224072394828:web:e96d62dbb71240e0e2ece9"
};
export const firebaseReady = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);
let cached = null;
export async function initFirebase() {
  if (!firebaseReady) return null;
  if (cached) return cached;
  const { initializeApp } = await import('firebase/app');
  const { getAuth, signInAnonymously, onAuthStateChanged } = await import('firebase/auth');
  const { getFirestore } = await import('firebase/firestore');
  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const db = getFirestore(app);
  let rtdb = null;
  if (firebaseConfig.databaseURL) {
    const { getDatabase } = await import('firebase/database');
    rtdb = getDatabase(app);
  }
  const user = await new Promise((resolve, reject) => {
    const unsub = onAuthStateChanged(auth, u => { if (u) { unsub(); resolve(u); } }, reject);
    signInAnonymously(auth).catch(reject);
  });
  cached = { auth, db, rtdb, uid: user.uid };
  return cached;
}
export async function loadCloudProfile() {
  const fb = await initFirebase(); if (!fb) return null;
  const { doc, getDoc } = await import('firebase/firestore');
  const snap = await getDoc(doc(fb.db, 'users', fb.uid));
  return snap.exists() ? snap.data() : null;
}
export async function saveCloudProfile(profile) {
  const fb = await initFirebase(); if (!fb) return;
  const { doc, setDoc, serverTimestamp } = await import('firebase/firestore');
  await setDoc(doc(fb.db, 'users', fb.uid), { ...profile, uid: fb.uid, updatedAt: serverTimestamp() }, { merge: true });
}
export async function claimUsername(name) {
  const fb = await initFirebase(); if (!fb) return true;
  const { doc, runTransaction } = await import('firebase/firestore');
  const ref = doc(fb.db, 'usernames', name.toLowerCase());
  return runTransaction(fb.db, async tx => {
    const snap = await tx.get(ref);
    if (snap.exists() && snap.data().uid !== fb.uid) return false;
    tx.set(ref, { uid: fb.uid, name });
    return true;
  });
}
export async function loadLeaderboard() {
  const fb = await initFirebase(); if (!fb) return [];
  const { collection, query, orderBy, limit, getDocs } = await import('firebase/firestore');
  const snap = await getDocs(query(collection(fb.db, 'users'), orderBy('xp', 'desc'), limit(20)));
  return snap.docs.map(d => { const v = d.data(); return { name: v.name, xp: v.xp || 0, coins: v.coins || 0 }; });
}
