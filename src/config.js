// Firebase web config for this app's OWN Firebase project (not Farm Jobs' — kept separate so the two apps'
// security rules can never overwrite each other). Public identifiers, not secrets: security is firestore.rules.
// Fill in from Firebase console > Project settings > Your apps > Web app (see docs/SETUP.md step 4).
// Firebase project `turkey-collection-5f783` (number 481172829238).
export const firebaseConfig = {
  apiKey: 'AIzaSyD_A4C46krLG5wkcvAwM6qKtQCv0PEEIOE',
  authDomain: 'turkey-collection-5f783.firebaseapp.com',
  projectId: 'turkey-collection-5f783',
  messagingSenderId: '481172829238',
  appId: '1:481172829238:web:715f34398abf7789439497',
};
// Google sign-in button (Google Identity Services) — the Firebase popup fails on iPhone Safari (see Farm Jobs).
// OAuth client "Web client (auto created by Google Service)" in this Firebase project's Google Cloud project >
// APIs & Services > Credentials. Authorised JavaScript origins must include https://lturkeyfarmer.github.io .
// Public identifier, not a secret. Empty = fall back to the Firebase popup.
export const GOOGLE_CLIENT_ID = '481172829238-78smt3t8jrrmcjmsgvv69kclofina1r2.apps.googleusercontent.com';
// Default colour timings for the pickup screen (admin can change them in Settings).
export const DEFAULT_GREEN_MINS = 3;
export const DEFAULT_AMBER_MINS = 5;
