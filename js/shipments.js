import { db } from "./firebase.js";

import {
  doc,
  collection,
  runTransaction,
  serverTimestamp,
  query,
  where,
  onSnapshot,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

import {
  PRODUCT_CODES,
  validateItems,
  calculateRemainingStock
} from "./transactions.js";

/* 물품 이동 등록 */

export async function registerShipment(data, user) {

  if (!user?.uid) {
    throw new Error("로그인 정보가 없습니다.");
  }

  const type = data.type;
  const from = data.from;
  const to = data.to;

  if (type === "TRANSFER") {

    if (
      user.role !== "HQ"
      || from !== "WAREHOUSE"
      || !["SEOUL", "BUSAN"].includes(to)
    ) {
      throw new Error("지점 출고 권한이 없습니다.");
    }

  } else if (type === "RETURN") {

    if (
      !["SEOUL", "BUSAN"].includes(user.role)
      || from !== user.location
      || to !== "WAREHOUSE"
    ) {
      throw new Error("본사 반납 권한이 없습니다.");
    }

  } else {
    throw new Error("물품 이동 유형이 올바르지 않습니다.");
  }

  const items = validateItems(data.items);
  const memo = String(data.memo || "").trim();

  if (memo.length > 500) {
    throw new Error("비고는 500자 이내로 입력해 주세요.");
  }

  const inventoryRef = doc(db, "inventory", from);

  const shipmentRef = doc(
    collection(db, "shipments"),
    data.operationId
  );

  const transactionRef = doc(
    db,
    "transactions",
    shipmentRef.id
  );

  return runTransaction(db, async transaction => {

    const existing = await transaction.get(shipmentRef);
    const snapshot = await transaction.get(inventoryRef);

    if (existing.exists()) {
      const previous = existing.data();

      if (
        previous.sentBy === user.uid
        && previous.type === type
        && previous.from === from
        && previous.to === to
        && previous.memo === memo
        && PRODUCT_CODES.every(
          code => previous.items?.[code] === items[code]
        )
      ) {
        return shipmentRef.id;
      }

      throw new Error("이미 사용된 물품 이동 번호입니다.");
    }

    if (!snapshot.exists()) {
      throw new Error("재고 정보가 없습니다.");
    }

    const stock = snapshot.data();

    if (
      from === "WAREHOUSE"
      && stock.initialized !== true
    ) {
      throw new Error("초기 재고를 먼저 등록해 주세요.");
    }

    const remaining = calculateRemainingStock(stock, items);
    const stockBefore = Object.fromEntries(
      PRODUCT_CODES.map(code => [code, stock[code]])
    );

    const stockAfter = { ...remaining };

    transaction.update(inventoryRef, {
      ...remaining,

      lastTransactionId: transactionRef.id,
      updatedAt: serverTimestamp()
    });

    transaction.set(shipmentRef, {
      type,
      from,
      to,

      status: "PENDING",

      items,

      sentBy: user.uid,
      sentByName: user.name,
      sentAt: serverTimestamp(),

      receivedBy: null,
      receivedAt: null,
      receivedItems: null,

      memo
    });

    transaction.set(transactionRef, {
      type: type === "TRANSFER"
        ? "TRANSFER_OUT"
        : "RETURN_OUT",

      location: from,
      destination: to,

      shipmentId: shipmentRef.id,

      items,

      createdBy: user.uid,
      createdByRole: user.role,
      createdByName: user.name,
      stockBefore,
      stockAfter,

      createdAt: serverTimestamp(),
      memo
    });

    return shipmentRef.id;
  });
}
/* ========================================
   입고 확인 대기 목록 실시간 조회
======================================== */

export function watchPendingShipments(user, onData, onError) {

  const reference = query(
    collection(db, "shipments"),

    where("to", "==", user.location),
    where("status", "==", "PENDING")
  );

  return onSnapshot(
    reference,

    snapshot => {

      const shipments = snapshot.docs.map(document => ({
        ...document.data(),
        id: document.id
      }));

      shipments.sort((a, b) =>
        (b.sentAt?.seconds || 0)
        - (a.sentAt?.seconds || 0)
      );

      onData(shipments);
    },

    onError
  );
}

/* ========================================
   물품 수령 확인
======================================== */

export async function confirmShipment(
  shipmentId,
  receivedItems,
  memo,
  user
) {

  if (!user?.uid) {
    throw new Error("로그인 정보가 없습니다.");
  }

  const items = {};

  for (const code of PRODUCT_CODES) {

    const quantity = receivedItems[code];

    if (!Number.isSafeInteger(quantity) || quantity < 0) {
      throw new Error("수령 수량을 확인해 주세요.");
    }

    items[code] = quantity;
  }

  memo = String(memo || "").trim();

  if (memo.length > 500) {
    throw new Error("비고는 500자 이내로 입력해 주세요.");
  }

  const shipmentRef = doc(db, "shipments", shipmentId);

  const inventoryRef = doc(
    db,
    "inventory",
    user.location
  );

  const transactionRef = doc(
    db,
    "transactions",
    `${shipmentId}_IN`
  );

  return runTransaction(db, async transaction => {

    const shipmentSnapshot = await transaction.get(shipmentRef);

    if (!shipmentSnapshot.exists()) {
      throw new Error("발송 정보가 없습니다.");
    }

    const shipment = shipmentSnapshot.data();

    if (shipment.to !== user.location) {
      throw new Error("입고 확인 권한이 없습니다.");
    }

    if (
      shipment.type === "TRANSFER"
      && !["SEOUL", "BUSAN"].includes(user.role)
    ) {
      throw new Error("지점 관리자만 확인할 수 있습니다.");
    }

    if (
      shipment.type === "RETURN"
      && user.role !== "HQ"
    ) {
      throw new Error("본사 관리자만 확인할 수 있습니다.");
    }

    if (shipment.status !== "PENDING") {
      throw new Error("이미 처리된 물품입니다.");
    }

    const matched = PRODUCT_CODES.every(
      code => items[code] === shipment.items[code]
    );

    /* 수량 불일치 */

    if (!matched) {

      if (!memo) {
        throw new Error("수량 불일치 사유를 입력해 주세요.");
      }

      transaction.update(shipmentRef, {
        status: "DISCREPANCY",

        receivedItems: items,
        receivedBy: user.uid,
        receivedByName: user.name,
        receivedAt: serverTimestamp(),

        receiveMemo: memo
      });

      return "DISCREPANCY";
    }

    /* 정상 입고 */

    const inventorySnapshot = await transaction.get(inventoryRef);
    const existing = await transaction.get(transactionRef);

    if (existing.exists()) {
      throw new Error("이미 입고 처리된 물품입니다.");
    }

    if (!inventorySnapshot.exists()) {
      throw new Error("재고 정보가 없습니다.");
    }

    const stock = inventorySnapshot.data();

    if (
      user.location === "WAREHOUSE"
      && stock.initialized !== true
    ) {
      throw new Error("초기 재고를 먼저 등록해 주세요.");
    }

    const updated = {};

    for (const code of PRODUCT_CODES) {

      const current = stock[code];
      const quantity = current + items[code];

      if (
        !Number.isSafeInteger(current)
        || current < 0
        || !Number.isSafeInteger(quantity)
        || quantity < 0
      ) {
        throw new Error("재고 수량이 올바르지 않습니다.");
      }

      updated[code] = quantity;
    }

    transaction.update(inventoryRef, {
      ...updated,
      lastTransactionId: transactionRef.id,
      updatedAt: serverTimestamp()
    });

    transaction.update(shipmentRef, {
      status: "COMPLETED",

      receivedItems: items,
      receivedBy: user.uid,
      receivedByName: user.name,
      receivedAt: serverTimestamp(),

      receiveMemo: memo
    });

    transaction.set(transactionRef, {

      type: shipment.type === "TRANSFER"
        ? "TRANSFER_IN"
        : "RETURN_IN",

      location: shipment.to,
      source: shipment.from,
      shipmentId,

      items,

      createdBy: user.uid,
      createdByRole: user.role,
      createdByName: user.name,

      createdAt: serverTimestamp(),
      memo
    });

    return "COMPLETED";
  });
}
