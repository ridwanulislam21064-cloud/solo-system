/**
 * Firebase Configuration Template for Real-Time PC + Android Sync
 *
 * 1. Copy this file to `firebase-config.js` in the same folder
 *    (or paste the JSON directly into the in-app Settings -> Cloud Sync panel).
 * 2. Replace the placeholder values with your Firebase Web App credentials
 *    from Firebase Console -> Project Settings -> General -> Your apps.
 * 3. Enable Firestore Database and Anonymous Auth (or Email/Password) in Firebase Console.
 */
export const firebaseConfig = {
  apiKey: 'YOUR_FIREBASE_API_KEY',
  authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
  projectId: 'YOUR_PROJECT_ID',
  storageBucket: 'YOUR_PROJECT_ID.firebasestorage.app',
  messagingSenderId: 'YOUR_MESSAGING_SENDER_ID',
  appId: 'YOUR_FIREBASE_APP_ID'
};

/**
 * Optional fixed player sync ID so your PC wallpaper and Android app
 * point to the exact same Firestore document: `players/{syncPlayerId}`.
 * Leave blank to use Firebase Anonymous Auth UID.
 */
export const syncPlayerId = 'hunter-primary-001';
