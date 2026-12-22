import { auth, db } from "./firebase.js";

import {
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";

import {
  doc,
  getDoc
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

export const ROLE = Object.freeze({
  HQ: "HQ",
  SEOUL: "SEOUL",
  BUSAN: "BUSAN"
});

export const ROLE_LABEL = Object.freeze({
  HQ: "본사 관리자",
  SEOUL: "서울 관리자",
  BUSAN: "부산 관리자"
});

let currentUser = null;

async function getUserProfile(user) {
  const snapshot = await getDoc(
    doc(db, "user", user.uid)
  );

  if (!snapshot.exists()) {
    throw new Error("등록되지 않은 관리자입니다.");
  }

  const profile = snapshot.data();

  if (profile.active !== true) {
    throw new Error("비활성화된 계정입니다.");
  }

  if (!Object.values(ROLE).includes(profile.role)) {
    throw new Error("관리자 권한이 올바르지 않습니다.");
  }

  const expectedLocation = {
    HQ: "WAREHOUSE",
    SEOUL: "SEOUL",
    BUSAN: "BUSAN"
  };

  if (profile.location !== expectedLocation[profile.role]) {
    throw new Error("담당 장소 설정이 올바르지 않습니다.");
  }

  return {
    uid: user.uid,
    email: user.email,
    name: profile.name,
    role: profile.role,
    location: profile.location
  };
}

export async function login(email, password) {
  await setPersistence(auth, browserLocalPersistence);

  const result = await signInWithEmailAndPassword(
    auth,
    email.trim(),
    password
  );

  try {
    currentUser = await getUserProfile(result.user);
    return currentUser;
  } catch (error) {
    await logout();
    throw error;
  }
}

export async function logout() {
  currentUser = null;
  await signOut(auth);
}

export function watchAuth(callback, onError = console.error) {
  let revision = 0;

  return onAuthStateChanged(auth, async (user) => {
    const requestId = ++revision;

    if (!user) {
      currentUser = null;
      callback(null);
      return;
    }

    try {
      const profile = await getUserProfile(user);

      if (requestId !== revision) return;

      currentUser = profile;
      callback(currentUser);
    } catch (error) {
      if (requestId !== revision) return;

      currentUser = null;
      onError(error);
      await signOut(auth);
    }
  });
}

export function getCurrentUser() {
  return currentUser;
}

export function isHQ() {
  return currentUser?.role === ROLE.HQ;
}

export function isSeoul() {
  return currentUser?.role === ROLE.SEOUL;
}

export function isBusan() {
  return currentUser?.role === ROLE.BUSAN;
}
