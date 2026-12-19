import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, GoogleAuthProvider, signInWithPopup, signInWithCredential, signOut, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import { firebaseConfig, GOOGLE_CLIENT_ID } from './config.js';

// Local testing: http://localhost:PORT/?emu  talks to the Firebase emulators instead of the real project.
export const emulator = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('emu');
export const configured = emulator || !firebaseConfig.apiKey.startsWith('PASTE');

const app = initializeApp(emulator ? { apiKey: 'demo', projectId: 'demo-turkey-collection', authDomain: 'localhost' } : firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
if (emulator) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}
export const signIn = () => signInWithPopup(auth, new GoogleAuthProvider().setCustomParameters({ prompt: 'select_account' }));
export const useGoogleButton = !emulator && !!GOOGLE_CLIENT_ID;

// Google's own sign-in button: Google hands us an ID token directly, which we pass to Firebase.
// Avoids the firebaseapp.com handler page, which breaks on iPhone Safari (storage partitioning).
let gisLoaded;
const loadGis = () => gisLoaded ||= new Promise((res, rej) => {
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
  s.onload = res; s.onerror = () => rej(new Error("Couldn't reach Google. Check your signal and try again."));
  document.head.append(s);
});
export async function renderGoogleButton(el, onError) {
  await loadGis();
  google.accounts.id.initialize({
    client_id: GOOGLE_CLIENT_ID,
    callback: (resp) => signInWithCredential(auth, GoogleAuthProvider.credential(resp.credential)).catch(onError),
    ux_mode: 'popup', auto_select: false, cancel_on_tap_outside: true,
  });
  google.accounts.id.renderButton(el, { theme: 'filled_blue', size: 'large', shape: 'pill', text: 'signin_with', width: 280 });
}
export const logOut = () => { if (window.google?.accounts?.id) google.accounts.id.disableAutoSelect(); return signOut(auth); };
export const onUser = (cb) => onAuthStateChanged(auth, cb);

// Emulator only: lets automated tests sign in as a fake Google user without the popup.
if (emulator) {
  window.__emuSignIn = (sub, name) => signInWithCredential(auth, GoogleAuthProvider.credential(
    JSON.stringify({ sub, email: `${sub}@example.com`, name, email_verified: true })));
}
