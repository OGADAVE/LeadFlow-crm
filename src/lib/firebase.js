
import { initializeApp } from "firebase/app";
import { getAnalytics, isSupported } from "firebase/analytics";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

// Firebase project configuration
const firebaseConfig = {
  apiKey: "AIzaSyA7e7fAAHxeQKw4EIN507_aPTp6qY79zSE",
  authDomain: "leadflow-crm-cfbaf.firebaseapp.com",
  projectId: "leadflow-crm-cfbaf",
  storageBucket: "leadflow-crm-cfbaf.firebasestorage.app",
  messagingSenderId: "559193739742",
  appId: "1:559193739742:web:39f20e7138937db804cd4f",
  measurementId: "G-0TGV3C7RSY"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize Firebase services
export const auth = getAuth(app);
export const db = getFirestore(app);

// Initialize Analytics only where supported
export let analytics = null;

isSupported()
  .then((supported) => {
    if (supported) {
      analytics = getAnalytics(app);
    }
  })
  .catch((error) => {
    console.warn("Firebase Analytics initialization skipped:", error);
  });

export default app;
