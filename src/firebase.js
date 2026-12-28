// Isi firebaseConfig dari Firebase Console > Project settings > Your apps > Web.
// Selama masih kosong, game jalan mode lokal (localStorage) biar tetap bisa dites.
export const firebaseConfig = {
  apiKey: "AIzaSyCy9Pn6eiSLv90QG7VpthQMqsbyHbxkTN8",
  authDomain: "card-game-one.firebaseapp.com",
  projectId: "card-game-one",
  storageBucket: "card-game-one.firebasestorage.app",
  messagingSenderId: "224072394828",
  appId: "1:224072394828:web:e96d62dbb71240e0e2ece9"
};

export const firebaseReady = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);

let auth, db, rtdb;
export async function initFirebase() {
  if (!firebaseReady) return null;
  const { initializeApp } = await import('firebase/app');
  const { getAuth, signInAnonymously } = await import('firebase/auth');
  const { getFirestore } = await import('firebase/firestore');
  const { getDatabase } = await import('firebase/database');
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app); db = getFirestore(app); rtdb = getDatabase(app);
  const cred = await signInAnonymously(auth);
  return { auth, db, rtdb, uid: cred.user.uid };
}
export { auth, db, rtdb };
