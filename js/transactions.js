import { db } from "./firebase.js";

import {
  doc,
  collection,
  runTransaction,
  serverTimestamp,
  query,
  where,
  onSnapshot,
  Timestamp,
  getDocFromServer
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

export const PRODUCT_CODES = [
  "ST08",
  "ST16",
  "ST20",
  "BAT",
  "STAND"
];

export const PRODUCT_NAMES = {
  ST08: "8구 스테이션",
  ST16: "16구 스테이션",
  ST20: "20구 스테이션",
  BAT: "배터리",
  STAND: "스탠드"
};

export const LOCATIONS = [
  "WAREHOUSE",
  "SEOUL",
  "BUSAN"
];

/* 출고 수량 검증 */

export function validateItems(quantities) {
  const items = {};

  for (const code of PRODUCT_CODES) {
    const quantity = quantities[code];

    if (!Number.isSafeInteger(quantity) || quantity < 0) {
      throw new Error(
        `${PRODUCT_NAMES[code]} 수량을 확인해 주세요.`
      );
    }

    items[code] = quantity;
  }

  if (!PRODUCT_CODES.some(code => items[code] > 0)) {
    throw new Error("출고할 물품을 입력해 주세요.");
  }

  return items;
}

/* 출고 후 재고 계산 */

export function calculateRemainingStock(stock, items) {
  const remaining = {};

  for (const code of PRODUCT_CODES) {
    const available = stock[code];

    if (!Number.isSafeInteger(available) || available < 0) {
      throw new Error("재고 정보가 올바르지 않습니다.");
    }

    if (items[code] > available) {
      throw new Error(
        `${PRODUCT_NAMES[code]} 재고가 부족합니다.`
      );
    }

    remaining[code] = available - items[code];
  }

  return remaining;
}

/* 설치처 출고 */

export async function registerInstallOutbound(data, user) {

  if (!user?.uid) {
    throw new Error("로그인 정보가 없습니다.");
  }

  const location = data.location;

  if (!LOCATIONS.includes(location)) {
    throw new Error("출고 장소가 올바르지 않습니다.");
  }

  if (
    user.role !== "HQ"
    && user.location !== location
  ) {
    throw new Error("담당 지역만 출고할 수 있습니다.");
  }

  const storeName = String(data.storeName || "").trim();
  const memo = String(data.memo || "").trim();

  if (!storeName || storeName.length > 100) {
    throw new Error("설치처명을 확인해 주세요.");
  }

  if (memo.length > 500) {
    throw new Error("비고는 500자 이내로 입력해 주세요.");
  }

  if (!["NEW", "ADDITIONAL", "REPLACE"].includes(data.installType)) {
    throw new Error("출고 구분을 확인해 주세요.");
  }

  const items = validateItems(data.items);

  const inventoryRef = doc(db, "inventory", location);

  const transactionRef = doc(
    collection(db, "transactions"),
    data.operationId
  );

  return runTransaction(db, async transaction => {

    const existing = await transaction.get(transactionRef);
    const snapshot = await transaction.get(inventoryRef);

    if (existing.exists()) {
      const previous = existing.data();

      if (
        previous.createdBy === user.uid
        && previous.type === "INSTALL_OUT"
        && previous.location === location
        && previous.storeName === storeName
        && previous.installType === data.installType
        && previous.memo === memo
        && PRODUCT_CODES.every(
          code => previous.items?.[code] === items[code]
        )
      ) {
        return transactionRef.id;
      }

      throw new Error("이미 사용된 출고 등록 번호입니다.");
    }

    if (!snapshot.exists()) {
      throw new Error("출고 장소의 재고 정보가 없습니다.");
    }

    const stock = snapshot.data();

    if (
      location === "WAREHOUSE"
      && stock.initialized !== true
    ) {
      throw new Error("초기 재고를 먼저 등록해 주세요.");
    }

    const remaining = calculateRemainingStock(stock, items);
    const stockBefore = Object.fromEntries(
      PRODUCT_CODES.map(code => [
        code,
        stock[code]
      ])
    );

    const stockAfter = {
      ...remaining
    };

    transaction.update(inventoryRef, {
      ...remaining,

      lastTransactionId: transactionRef.id,
      updatedAt: serverTimestamp()
    });

    transaction.set(transactionRef, {
      type: "INSTALL_OUT",

      location,
      storeName,
      installType: data.installType,

      items,

      createdBy: user.uid,
      createdByRole: user.role,
      createdByName: user.name,

      createdAt: serverTimestamp(),
      stockBefore,
      stockAfter,
      memo
    });

    return transactionRef.id;
  });
}
/* ========================================
   신규 입고 및 설치처 회수
======================================== */

export async function registerInbound(data, user) {

  const { type, location, operationId } = data;

  if (!user?.uid) {
    throw new Error("로그인 정보가 없습니다.");
  }

  if (!LOCATIONS.includes(location)) {
    throw new Error("입고 장소가 올바르지 않습니다.");
  }

  if (type === "IMPORT") {

    if (user.role !== "HQ" || location !== "WAREHOUSE") {
      throw new Error("신규 입고 권한이 없습니다.");
    }

  } else if (["RECOVERY_IN", "DEFECTIVE_IN"].includes(type)) {

    if (user.role !== "HQ" && user.location !== location) {
      throw new Error("담당 지역만 입고할 수 있습니다.");
    }

  } else {
    throw new Error("입고 유형이 올바르지 않습니다.");
  }

  const items = validateItems(data.items);

  const sourceName = String(data.sourceName || "").trim();
  const memo = String(data.memo || "").trim();
  if (type === "DEFECTIVE_IN" && !memo) {
    throw new Error("불량 사유를 입력해 주세요.");
  }

  if (!sourceName || sourceName.length > 100) {
    throw new Error("입고처명을 확인해 주세요.");
  }

  if (memo.length > 500) {
    throw new Error("비고는 500자 이내로 입력해 주세요.");
  }

  const inventoryRef = doc(db, "inventory", location);

  const transactionRef = doc(
    db,
    "transactions",
    operationId
  );

  return runTransaction(db, async transaction => {

    const existing = await transaction.get(transactionRef);
    const snapshot = await transaction.get(inventoryRef);

    if (existing.exists()) {

      const previous = existing.data();

      if (
        previous.createdBy === user.uid
        && previous.type === type
        && previous.location === location
        && previous.sourceName === sourceName
        && previous.memo === memo
        && PRODUCT_CODES.every(
          code => previous.items?.[code] === items[code]
        )
      ) {
        return transactionRef.id;
      }

      throw new Error("이미 사용된 입고 등록 번호입니다.");
    }

    if (!snapshot.exists()) {
      throw new Error("재고 정보가 없습니다.");
    }

    const stock = snapshot.data();

    if (
      location === "WAREHOUSE"
      && stock.initialized !== true
    ) {
      throw new Error("초기 재고를 먼저 등록해 주세요.");
    }

    const isDefective = type === "DEFECTIVE_IN";

    const targetStock = isDefective
      ? stock.defective
      : stock;

    if (!targetStock) {
      throw new Error("불량 재고 초기 설정이 필요합니다.");
    }

    const updated = {};

    for (const code of PRODUCT_CODES) {

      const current = targetStock[code];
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
      ...(isDefective
        ? { defective: updated }
        : updated),

      lastTransactionId: transactionRef.id,
      updatedAt: serverTimestamp()
    });

    transaction.set(transactionRef, {
      type,
      location,
      sourceName,
      items,

      createdBy: user.uid,
      createdByRole: user.role,
      createdByName: user.name,

      createdAt: serverTimestamp(),
      memo
    });

    return transactionRef.id;
  });
}
/* ========================================
   입출고 내역 유형
======================================== */

export const TRANSACTION_TYPES = Object.freeze({

  INITIAL: {
    label: "초기 재고 등록",
    direction: "INITIAL",
    icon: "package-plus"
  },

  IMPORT: {
    label: "중국 신규 입고",
    direction: "IN",
    icon: "arrow-down-left"
  },

  RECOVERY_IN: {
    label: "설치처 회수",
    direction: "IN",
    icon: "rotate-ccw"
  },

  INSTALL_OUT: {
    label: "설치처 출고",
    direction: "OUT",
    icon: "arrow-up-right"
  },

  TRANSFER_OUT: {
    label: "지점 출고",
    direction: "OUT",
    icon: "truck"
  },

  TRANSFER_IN: {
    label: "지점 입고 확인",
    direction: "IN",
    icon: "package-check"
  },

  RETURN_OUT: {
    label: "본사 반납 발송",
    direction: "OUT",
    icon: "undo-2"
  },

  RETURN_IN: {
    label: "본사 반납 수령",
    direction: "IN",
    icon: "package-check"
  },
  DEFECTIVE_IN: {
    label: "불량품 회수",
    direction: "IN",
    icon: "package-x"
  },
});


/* ========================================
   한국 시간 기준 월별 조회 범위
======================================== */

function getMonthRange(year, month) {

  const start = new Date(
    Date.UTC(year, month - 1, 1) - 9 * 60 * 60 * 1000
  );

  const end = new Date(
    Date.UTC(year, month, 1) - 9 * 60 * 60 * 1000
  );

  return {
    start: Timestamp.fromDate(start),
    end: Timestamp.fromDate(end)
  };
}


/* ========================================
   월별 입출고 내역 실시간 조회
======================================== */

export function watchTransactions(
  user,
  year,
  month,
  onData,
  onError
) {

  const { start, end } = getMonthRange(year, month);

  const constraints = [
    where("createdAt", ">=", start),
    where("createdAt", "<", end)
  ];

  if (user.role !== "HQ") {

    constraints.push(
      where("location", "==", user.location)
    );
  }

  const reference = query(
    collection(db, "transactions"),
    ...constraints
  );

  return onSnapshot(
    reference,

    snapshot => {

      const records = snapshot.docs.map(document => ({
        ...document.data(),
        id: document.id
      }));

      records.sort((a, b) =>
        (b.createdAt?.toMillis() || 0)
        - (a.createdAt?.toMillis() || 0)
      );

      onData(records);
    },

    onError
  );
}
export async function getTransactionById(id) {

  const reference = doc(
    db,
    "transactions",
    id
  );

  const snapshot = await getDocFromServer(reference);

  if (!snapshot.exists()) {
    throw new Error("출고 내역을 찾을 수 없습니다.");
  }

  return {
    ...snapshot.data(),
    id: snapshot.id
  };
}
