// Firebase web config for this app's OWN Firebase project (not Farm Jobs' — kept separate so the two apps'
// security rules can never overwrite each other). Public identifiers, not secrets: security is firestore.rules.
// Fill in from Firebase console > Project settings > Your apps > Web app (see docs/SETUP.md step 4).
export const firebaseConfig = {
  apiKey: 'PASTE_API_KEY',
  authDomain: 'PASTE_PROJECT_ID.firebaseapp.com',
  projectId: 'PASTE_PROJECT_ID',
  messagingSenderId: 'PASTE_SENDER_ID',
  appId: 'PASTE_APP_ID',
};
// Google sign-in button (Google Identity Services) — the Firebase popup fails on iPhone Safari (see Farm Jobs).
// OAuth client "Web client (auto created by Google Service)" in this Firebase project's Google Cloud project >
// APIs & Services > Credentials. Authorised JavaScript origins must include https://lturkeyfarmer.github.io .
// Public identifier, not a secret. Empty = fall back to the Firebase popup.
export const GOOGLE_CLIENT_ID = '';
// Default colour timings for the pickup screen (admin can change them in Settings).
export const DEFAULT_GREEN_MINS = 3;
export const DEFAULT_AMBER_MINS = 5;
