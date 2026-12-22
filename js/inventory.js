import { db } from "./firebase.js";

import {
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

/* 실시간 재고 조회 */

export function watchInventory(location, onData, onError) {
  const reference = doc(db, "inventory", location);

  return onSnapshot(
    reference,

    (snapshot) => {
      if (!snapshot.exists()) {
        onError(
          new Error("재고 정보가 등록되지 않았습니다.")
        );
        return;
      }

      onData({
        ...snapshot.data(),
        id: snapshot.id
      });
    },

    (error) => {
      console.error("[Inventory Error]", error);
      onError(error);
    }
  );
}

/* ========================================
   물품별 박스 구성
======================================== */

export const BOX_SIZES = Object.freeze({
  BAT: 42,
  STAND: 5
});

/* ========================================
   EA 수량 표시
======================================== */

export function formatQuantity(quantity, code) {

  if (!Number.isSafeInteger(quantity) || quantity < 0) {
    return "—";
  }

  return `${quantity.toLocaleString("ko-KR")} EA`;
}

/* ========================================
   BOX + EA 환산 표시
======================================== */

export function formatBoxQuantity(quantity, code) {

  const boxSize = BOX_SIZES[code];

  if (
    !boxSize
    || !Number.isSafeInteger(quantity)
    || quantity < 0
  ) {
    return "";
  }

  const boxes = Math.floor(quantity / boxSize);
  const remainder = quantity % boxSize;

  if (remainder === 0) {
    return `${boxes.toLocaleString("ko-KR")} BOX`;
  }

  return `${boxes.toLocaleString("ko-KR")} BOX + ${remainder} EA`;
}

/* 기존 배터리 함수 호환 */

export function formatBatteryBox(quantity) {
  return formatBoxQuantity(quantity, "BAT");
}

/* ========================================
   BOX + EA → 총 EA 변환
======================================== */

export function calculateTotalQuantity(boxes, ea, code) {

  const boxSize = BOX_SIZES[code];

  if (
    !boxSize
    || !Number.isSafeInteger(boxes)
    || !Number.isSafeInteger(ea)
    || boxes < 0
    || ea < 0
  ) {
    throw new Error("물품 수량을 확인해 주세요.");
  }

  const total = boxes * boxSize + ea;

  if (!Number.isSafeInteger(total)) {
    throw new Error("입력 가능한 수량을 초과했습니다.");
  }

  return total;
}

export async function initializeInventory(quantities, user) {
  if (user?.role !== "HQ") {
    throw new Error("본사 관리자만 등록할 수 있습니다.");
  }

  const codes = ["ST08", "ST16", "ST20", "BAT", "STAND"];

  const items = {};

  for (const code of codes) {
    const quantity = quantities[code];

    if (!Number.isSafeInteger(quantity) || quantity < 0) {
      throw new Error("재고 수량을 확인해 주세요.");
    }

    items[code] = quantity;
  }

  const inventoryRef = doc(db, "inventory", "WAREHOUSE");

  const transactionRef = doc(
    db,
    "transactions",
    "INITIAL_WAREHOUSE"
  );

  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(inventoryRef);

    if (!snapshot.exists()) {
      throw new Error("창고 정보가 없습니다.");
    }

    const current = snapshot.data();

    if (current.initialized === true) {
      throw new Error("이미 초기 재고가 등록되었습니다.");
    }

    if (codes.some(code => current[code] !== 0)) {
      throw new Error("기존 재고가 있어 초기 등록할 수 없습니다.");
    }

    transaction.update(inventoryRef, {
      ...items,
      initialized: true,
      initializedAt: serverTimestamp(),
      initializedBy: user.uid
    });

    transaction.set(transactionRef, {
      type: "INITIAL",
      location: "WAREHOUSE",
      items: items,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
      memo: "사무실창고 초기 재고 등록"
    });
  });
}
