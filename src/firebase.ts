import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

// Vite ব্যবহার করলে .env ফাইলের VITE_ ভেরিয়েবল থেকে আসবে
const app = initializeApp({
 apiKey: "AIzaSyCFXskocerod2fwUHAGv7gmLlHmvPj2y8g",
  authDomain: "monthlycalculator-c6f74.firebaseapp.com",
  projectId: "monthlycalculator-c6f74",
  storageBucket: "monthlycalculator-c6f74.firebasestorage.app",
  messagingSenderId: "863381101545",
  appId: "1:863381101545:web:69c43c8aa1a9c7c6394978",
  measurementId: "G-Q5KC1YNG1N"
});

export const auth = getAuth(app);
export const db = getFirestore(app);
export const googleProvider = new GoogleAuthProvider();
