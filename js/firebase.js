import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCCbS-RoZ5WCwGCV25GCJBWM3EORbqC7RE",
  authDomain: "inventory-management-2c403.firebaseapp.com",
  projectId: "inventory-management-2c403",
  storageBucket: "inventory-management-2c403.firebasestorage.app",
  messagingSenderId: "222177084434",
  appId: "1:222177084434:web:346d3d2933298f643d44cb"
};

const app = initializeApp(firebaseConfig);

const auth = getAuth(app);
const db = getFirestore(app);

export { app, auth, db };
