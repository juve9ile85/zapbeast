import {
  registerInstallOutbound,
  registerInbound,
  watchTransactions,
  TRANSACTION_TYPES,
  getTransactionById
} from "./transactions.js";

import {
  registerShipment,
  watchPendingShipments,
  confirmShipment
} from "./shipments.js";
import {
  login,
  logout,
  watchAuth,
  ROLE_LABEL
} from "./auth.js";

import {
  watchInventory,
  formatQuantity,
  formatBatteryBox,
  formatBoxQuantity,
  calculateTotalQuantity,
  initializeInventory,
  BOX_SIZES
} from "./inventory.js";

import {
  createInvoice,
  downloadInvoicePNG,
  downloadInvoicePDF,
  prepareInvoiceShare,
  shareInvoice
} from "./invoice.js";

import {
  downloadStockExcel,
  createStockReport,
  downloadStockPNG,
  downloadStockPDF,
  createReportFile,
  downloadFile
} from "./stockReport.js";
/* DOM */

const $ = (id) => document.getElementById(id);

const loadingScreen = $("loadingScreen");
const loginScreen = $("loginScreen");
const appScreen = $("appScreen");

const loginForm = $("loginForm");
const loginBtn = $("loginBtn");
const logoutBtn = $("logoutBtn");

const mainContent = $("mainContent");
const bottomNav = $("bottomNav");
const toast = $("toast");

/* 상태 관리 */

let currentUser = null;
let currentPage = "home";
let toastTimer = null;

let inventoryListeners = [];
let inventoryCache = {};
let inventoryRevision = 0;
let pendingShipmentListener = null;
let pendingShipments = [];

/* 입출고 내역 상태 */

let historyListener = null;
let historyRevision = 0;

let historyRecords = [];
let historyLoading = true;
let historyError = "";

let historyYear = 0;
let historyMonth = 0;

let historyLocation = "ALL";
let historyDirection = "ALL";
let historyKeyword = "";

/* 장소 */

const LOCATION_LABEL = {
  WAREHOUSE: "사무실창고",
  SEOUL: "서울",
  BUSAN: "부산"
};

/* 물품 */

const PRODUCTS = [
  {
    code: "ST08",
    name: "8구 스테이션",
    unit: "EA"
  },
  {
    code: "ST16",
    name: "16구 스테이션",
    unit: "EA"
  },
  {
    code: "ST20",
    name: "20구 스테이션",
    unit: "EA"
  },
  {
    code: "BAT",
    name: "배터리",
    unit: "EA",
    boxSize: 42
  },
  {
    code: "STAND",
    name: "스탠드",
    unit: "EA",
    boxSize: 5
  }
];

/* 본사 메뉴 */

const HQ_MENUS = [
  { id: "home", label: "홈", icon: "house" },
  { id: "inventory", label: "재고", icon: "package" },
  { id: "inbound", label: "입고", icon: "arrow-down-to-line" },
  { id: "outbound", label: "출고", icon: "arrow-up-from-line" },
  { id: "history", label: "내역", icon: "history" }
];

/* 지점 메뉴 */

const BRANCH_MENUS = [
  { id: "home", label: "홈", icon: "house" },
  { id: "inbound", label: "입고", icon: "arrow-down-to-line" },
  { id: "outbound", label: "출고", icon: "arrow-up-from-line" },
  { id: "history", label: "내역", icon: "history" }
];

/* 입고 메뉴 */

const INBOUND_ACTIONS = {
  HQ: [
    {
      id: "import",
      title: "신규 입고",
      description: "중국 수입 물품 등록",
      icon: "container"
    },
    {
      id: "return-receive",
      title: "반납 확인",
      description: "서울·부산에서 발송한 물품",
      icon: "package-check"
    },
    {
      id: "recovery",
      title: "설치처 회수",
      description: "설치 물품 회수 등록",
      icon: "rotate-ccw"
    }
  ],

  BRANCH: [
    {
      id: "transfer-receive",
      title: "입고 확인",
      description: "본사에서 발송한 물품",
      icon: "package-check"
    },
    {
      id: "recovery",
      title: "설치처 회수",
      description: "설치 물품 회수 등록",
      icon: "rotate-ccw"
    }
  ]
};

/* 출고 메뉴 */

const OUTBOUND_ACTIONS = {
  HQ: [
    {
      id: "transfer",
      title: "지점 출고",
      description: "서울·부산으로 물품 발송",
      icon: "truck"
    },
    {
      id: "install",
      title: "설치처 출고",
      description: "전체 지역 설치 물품 등록",
      icon: "store"
    }
  ],

  BRANCH: [
    {
      id: "install",
      title: "설치처 출고",
      description: "신규 설치 및 추가 설치",
      icon: "store"
    },
    {
      id: "return",
      title: "본사 반납",
      description: "보유 재고 본사 발송",
      icon: "undo-2"
    }
  ]
};
function stopShipmentListener() {

  if (pendingShipmentListener) {
    pendingShipmentListener();
    pendingShipmentListener = null;
  }

  pendingShipments = [];
}

function startShipmentListener() {

  stopShipmentListener();

  if (!currentUser) return;

  const uid = currentUser.uid;

  pendingShipmentListener = watchPendingShipments(
    currentUser,

    shipments => {

      if (currentUser?.uid !== uid) return;

      pendingShipments = shipments;

      updatePendingUI();
    },

    error => {
      console.error("[입고 대기 조회 실패]", error);
    }
  );
}

function updatePendingUI() {

  const count = $("pendingCount");

  if (count) {
    count.textContent = `${pendingShipments.length} 건`;
  }

  const list = $("pendingShipmentList");

  if (list) {
    renderPendingShipmentList(list);
  }
}
/* 공통 함수 */

function refreshIcons() {
  window.lucide?.createIcons();
}
/* ========================================
   커스텀 드롭다운
======================================== */

function closeCustomDropdowns(except = null) {
  document.querySelectorAll(".custom-select.is-open")
    .forEach(dropdown => {
      if (dropdown === except) return;

      dropdown.classList.remove("is-open");

      dropdown.querySelector(".custom-select-trigger")
        .setAttribute("aria-expanded", "false");
    });
}

function createCustomSelect(select) {

  if (!select || select.dataset.customized === "true") {
    return;
  }

  select.dataset.customized = "true";

  const wrapper = document.createElement("div");
  wrapper.className = "custom-select";

  const trigger = document.createElement("button");

  trigger.type = "button";
  trigger.className = "custom-select-trigger";

  trigger.setAttribute("aria-expanded", "false");
  trigger.setAttribute("aria-haspopup", "listbox");
  trigger.setAttribute(
    "aria-label",
    select.labels?.[0]?.textContent.trim() || "항목 선택"
  );

  trigger.innerHTML = `
        <div class="custom-select-content">
            <i data-lucide="map-pin"></i>
            <span class="custom-select-value"></span>
        </div>

        <i
            class="custom-select-arrow"
            data-lucide="chevron-down"
        ></i>
    `;

  const menu = document.createElement("div");

  menu.className = "custom-select-menu";
  menu.setAttribute("role", "listbox");

  select.before(wrapper);

  wrapper.append(select, trigger, menu);

  select.classList.add("custom-select-native");
  select.tabIndex = -1;
  select.setAttribute("aria-hidden", "true");

  const valueLabel = trigger.querySelector(
    ".custom-select-value"
  );

  function closeMenu() {
    wrapper.classList.remove("is-open");
    trigger.setAttribute("aria-expanded", "false");
  }

  function openMenu() {
    if (select.disabled) return;

    closeCustomDropdowns(wrapper);

    wrapper.classList.add("is-open");
    trigger.setAttribute("aria-expanded", "true");

    // 마우스 환경에서만 옵션에 포커스 적용
    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
      const selected = menu.querySelector(".is-selected");
      const first = menu.querySelector(".custom-select-option");

      (selected || first)?.focus();
    }
  }

  function sync() {

    const selected = select.options[select.selectedIndex];

    valueLabel.textContent =
      selected?.textContent.trim() || "선택해 주세요";

    valueLabel.classList.toggle(
      "is-placeholder",
      !select.value
    );

    trigger.disabled = select.disabled;

    wrapper.classList.toggle(
      "is-disabled",
      select.disabled
    );

    if (select.disabled) {
      closeMenu();
    }

    menu.querySelectorAll(".custom-select-option")
      .forEach(option => {

        const active =
          option.dataset.value === select.value;

        option.classList.toggle(
          "is-selected",
          active
        );

        option.setAttribute(
          "aria-selected",
          String(active)
        );
      });
  }

  [...select.options].forEach(option => {

    if (!option.value || option.disabled) return;

    const item = document.createElement("button");

    item.type = "button";
    item.className = "custom-select-option";
    item.dataset.value = option.value;

    item.setAttribute("role", "option");

    const icon = document.createElement("i");

    icon.dataset.lucide =
      option.value === "WAREHOUSE"
        ? "warehouse"
        : "map-pin";

    const label = document.createElement("span");

    label.textContent = option.textContent.trim();

    const check = document.createElement("i");

    check.className = "custom-select-check";
    check.dataset.lucide = "check";

    item.append(icon, label, check);

    item.addEventListener("click", () => {

      if (select.disabled) return;

      select.value = option.value;

      select.dispatchEvent(
        new Event("change", {
          bubbles: true
        })
      );

      closeMenu();
      trigger.focus();
    });

    menu.appendChild(item);
  });

  trigger.addEventListener("click", () => {

    if (wrapper.classList.contains("is-open")) {
      closeMenu();
    } else {
      openMenu();
    }
  });

  trigger.addEventListener("keydown", event => {

    if (event.key === "ArrowDown"
      || event.key === "ArrowUp") {

      event.preventDefault();
      openMenu();
    }
  });

  menu.addEventListener("keydown", event => {

    const options = [
      ...menu.querySelectorAll(".custom-select-option")
    ];

    const index = options.indexOf(document.activeElement);

    if (event.key === "ArrowDown") {

      event.preventDefault();

      options[(index + 1) % options.length]?.focus();

    } else if (event.key === "ArrowUp") {

      event.preventDefault();

      options[
      (index - 1 + options.length) % options.length
        ]?.focus();

    } else if (event.key === "Escape") {

      event.preventDefault();

      closeMenu();
      trigger.focus();
    }
  });



  select.addEventListener("change", sync);

  select.addEventListener("invalid", event => {

    event.preventDefault();

    trigger.focus();
    openMenu();

    showToast("항목을 선택해 주세요.", true);
  });

  sync();
}
/* ========================================
   BOX + EA 커스텀 수량 입력
======================================== */

function createBoxQuantityInput(form, code) {

  const boxSize = BOX_SIZES[code];

  const original = form.elements.namedItem(code);

  if (
    !boxSize
    || !original
    || original.dataset.boxCustomized === "true"
  ) {
    return;
  }

  original.dataset.boxCustomized = "true";

  const wrapper = document.createElement("div");

  wrapper.className = "box-quantity-control";

  wrapper.innerHTML = `
        <div class="box-quantity-caption">
            1 BOX = ${boxSize} EA
        </div>

        <div class="box-quantity-inputs">

            <div class="box-quantity-field">
                <input
                    type="number"
                    class="box-count-input"
                    min="0"
                    step="1"
                    inputmode="numeric"
                    aria-label="박스 수량"
                    required
                >
                <span>BOX</span>
            </div>

            <span class="box-quantity-plus">+</span>

            <div class="box-quantity-field">
                <input
                    type="number"
                    class="ea-count-input"
                    min="0"
                    step="1"
                    inputmode="numeric"
                    aria-label="낱개 수량"
                    required
                >
                <span>EA</span>
            </div>

        </div>

        <div class="box-quantity-total">
            총 <strong>0 EA</strong>
        </div>
    `;

  const boxInput = wrapper.querySelector(".box-count-input");
  const eaInput = wrapper.querySelector(".ea-count-input");
  const totalLabel = wrapper.querySelector(
    ".box-quantity-total strong"
  );

  const originalParent = original.parentElement;

  originalParent.classList.add("has-box-quantity");

  originalParent.after(wrapper);

  function syncFromOriginal() {

    const quantity = original.valueAsNumber;

    const valid =
      Number.isSafeInteger(quantity)
      && quantity >= 0;

    const total = valid ? quantity : 0;

    original.value = total;

    boxInput.value = Math.floor(total / boxSize);
    eaInput.value = total % boxSize;

    boxInput.disabled = original.disabled;
    eaInput.disabled = original.disabled;

    boxInput.setCustomValidity("");
    eaInput.setCustomValidity("");

    totalLabel.textContent =
      `${total.toLocaleString("ko-KR")} EA`;
  }

  function updateTotal() {

    boxInput.setCustomValidity("");
    eaInput.setCustomValidity("");

    try {

      const total = calculateTotalQuantity(
        boxInput.valueAsNumber,
        eaInput.valueAsNumber,
        code
      );

      if (
        original.hasAttribute("max")
        && total > Number(original.max)
      ) {
        throw new Error("보유 재고를 초과했습니다.");
      }

      original.value = total;

      totalLabel.textContent =
        `${total.toLocaleString("ko-KR")} EA`;

    } catch (error) {

      original.value = "";

      eaInput.setCustomValidity(error.message);

      totalLabel.textContent = "수량 확인 필요";
    }

    original.dispatchEvent(
      new Event("input", {
        bubbles: true
      })
    );
  }

  boxInput.addEventListener("input", updateTotal);
  eaInput.addEventListener("input", updateTotal);

  original.addEventListener("change", syncFromOriginal);

  const observer = new MutationObserver(() => {

    boxInput.disabled = original.disabled;
    eaInput.disabled = original.disabled;

    if (!original.disabled) {
      updateTotal();
    }
  });

  observer.observe(original, {
    attributes: true,
    attributeFilter: ["disabled", "max"]
  });

  original.addEventListener("invalid", event => {

    event.preventDefault();

    eaInput.focus();

    showToast("물품 수량을 확인해 주세요.", true);
  });

  form.addEventListener("box-quantity-reset", () => {

    boxInput.setCustomValidity("");
    eaInput.setCustomValidity("");

    syncFromOriginal();
  });

  syncFromOriginal();
}

function applyBoxQuantityInputs(form) {

  Object.keys(BOX_SIZES).forEach(code => {
    createBoxQuantityInput(form, code);
  });
}
/* 드롭다운 외부 클릭 시 닫기 */

document.addEventListener("click", event => {

  if (!event.target.closest(".custom-select")) {
    closeCustomDropdowns();
  }
});

function isHQ() {
  return currentUser?.role === "HQ";
}

function getMenus() {
  return isHQ() ? HQ_MENUS : BRANCH_MENUS;
}

/* 토스트 */

function showToast(message, error = false) {
  clearTimeout(toastTimer);

  toast.textContent = message;

  toast.classList.toggle("is-error", error);
  toast.classList.add("is-visible");

  toastTimer = setTimeout(() => {
    toast.classList.remove("is-visible");
  }, 3000);
}

/* 오류 메시지 */

function getErrorMessage(error) {
  const messages = {
    "auth/invalid-credential":
      "이메일 또는 비밀번호를 확인해 주세요.",

    "auth/invalid-email":
      "이메일 형식이 올바르지 않습니다.",

    "auth/too-many-requests":
      "잠시 후 다시 시도해 주세요.",

    "auth/network-request-failed":
      "인터넷 연결을 확인해 주세요.",

    "permission-denied":
      "데이터 접근 권한이 없습니다.",

    "unavailable":
      "서버 연결을 확인해 주세요."
  };

  return messages[error?.code]
    || error?.message
    || "오류가 발생했습니다.";
}

/* ========================================
   실시간 재고 관리
======================================== */

function stopInventoryListeners() {
  inventoryRevision++;

  inventoryListeners.forEach((unsubscribe) => {
    if (typeof unsubscribe === "function") {
      unsubscribe();
    }
  });

  inventoryListeners = [];
  inventoryCache = {};
}

function startInventoryListeners() {
  stopInventoryListeners();

  if (!currentUser) return;

  const revision = inventoryRevision;

  const locations = isHQ()
    ? ["WAREHOUSE", "SEOUL", "BUSAN"]
    : [currentUser.location];

  locations.forEach((location) => {
    const unsubscribe = watchInventory(
      location,

      (data) => {
        if (revision !== inventoryRevision) {
          return;
        }

        console.log("[재고 연동]", location, data);

        inventoryCache[location] = data;

        updateInventoryUI();
      },

      (error) => {
        if (revision !== inventoryRevision) {
          return;
        }

        console.error(
          "[재고 조회 실패]",
          location,
          error
        );

        delete inventoryCache[location];

        updateInventoryUI();

        showToast(
          `${LOCATION_LABEL[location]} 재고 조회 실패`,
          true
        );
      }
    );

    inventoryListeners.push(unsubscribe);
  });
}

/* 재고 화면 업데이트 */

function updateInventoryUI() {
  const elements = mainContent.querySelectorAll(
    "[data-location][data-product]"
  );

  elements.forEach((element) => {
    const location = element.dataset.location;
    const code = element.dataset.product;

    const quantity = inventoryCache[location]?.[code];

    element.replaceChildren();

    const formatted = formatQuantity(quantity, code);

    const amount = document.createElement("span");
    amount.className = "stock-amount";

    if (formatted === "—") {
      amount.textContent = formatted;
    } else {
      const [number, unit] = formatted.split(" ");

      amount.textContent = number;

      const unitLabel = document.createElement("span");
      unitLabel.className = "stock-unit";
      unitLabel.textContent = unit;

      amount.appendChild(unitLabel);
    }

    element.appendChild(amount);

    if (
      BOX_SIZES[code]
      && Number.isSafeInteger(quantity)
      && quantity >= 0
    ) {
      const detail = document.createElement("span");

      detail.className = "stock-detail";
      detail.textContent = formatBoxQuantity(quantity, code);

      element.appendChild(detail);
    }
    const defectiveQuantity =
      inventoryCache[location]?.defective?.[code];

    if (
      Number.isSafeInteger(defectiveQuantity)
      && defectiveQuantity > 0
    ) {

      const defectiveLabel = document.createElement("span");

      defectiveLabel.className = "stock-defective";

      defectiveLabel.textContent =
        `불량 ${formatQuantity(defectiveQuantity, code)}`;

      element.appendChild(defectiveLabel);
    }
  });
  mainContent.querySelectorAll(
    "[data-init-location]"
  ).forEach((button) => {
    const location = button.dataset.initLocation;
    const data = inventoryCache[location];

    const emptyStock = PRODUCTS.every(
      product => data?.[product.code] === 0
    );

    button.hidden = !(
      isHQ()
      && location === "WAREHOUSE"
      && data
      && data.initialized !== true
      && emptyStock
    );
  });
  const outboundForm = mainContent.querySelector(
    ".outbound-form"
  );

  if (outboundForm) {
    outboundForm.dispatchEvent(
      new Event("inventory-updated")
    );
  }
}

/* ========================================
   로그인 화면
======================================== */

function showLogin() {
  stopHistoryListener();

  stopInventoryListeners();

  currentUser = null;
  currentPage = "home";

  loadingScreen.hidden = true;
  appScreen.hidden = true;
  loginScreen.hidden = false;

  mainContent.replaceChildren();
  bottomNav.replaceChildren();

  $("password").value = "";

  refreshIcons();
  stopShipmentListener();
}

/* 메인 화면 */

function showApp(user) {
  currentUser = user;

  loadingScreen.hidden = true;
  loginScreen.hidden = true;
  appScreen.hidden = false;

  startInventoryListeners();
  startShipmentListener();

  navigate("home");
}

/* ========================================
   하단 메뉴
======================================== */

function renderNavigation() {
  bottomNav.replaceChildren();

  getMenus().forEach((menu) => {
    const button = document.createElement("button");

    button.type = "button";
    button.className = "nav-item";

    if (menu.id === currentPage) {
      button.classList.add("is-active");
      button.setAttribute("aria-current", "page");
    }

    const icon = document.createElement("i");
    icon.dataset.lucide = menu.icon;

    const label = document.createElement("span");
    label.textContent = menu.label;

    button.append(icon, label);

    button.addEventListener("click", () => {
      navigate(menu.id);
    });

    bottomNav.appendChild(button);
  });

  refreshIcons();
}

/* ========================================
   화면 제목
======================================== */

function createHeading(title, description = "") {
  const heading = document.createElement("div");
  heading.className = "page-heading";

  const eyebrow = document.createElement("p");
  eyebrow.className = "page-eyebrow";
  eyebrow.textContent = ROLE_LABEL[currentUser.role];

  const h1 = document.createElement("h1");
  h1.className = "page-title";
  h1.textContent = title;

  heading.append(eyebrow, h1);

  if (description) {
    const p = document.createElement("p");

    p.className = "page-description";
    p.textContent = description;

    heading.appendChild(p);
  }

  return heading;
}

/* ========================================
   재고 카드
======================================== */

function createStockCard(location) {
  const card = document.createElement("section");
  card.className = "card";

  const header = document.createElement("div");
  header.className = "card-header";

  const title = document.createElement("h2");
  title.textContent = LOCATION_LABEL[location];

  const icon = document.createElement("i");
  icon.dataset.lucide = "warehouse";

  header.append(title, icon);

  const list = document.createElement("div");
  list.className = "stock-list";

  PRODUCTS.forEach((product) => {
    const row = document.createElement("div");
    row.className = "stock-row";

    const name = document.createElement("span");
    name.className = "stock-name";
    name.textContent = product.name;

    const value = document.createElement("span");
    value.className = "stock-value";

    value.dataset.location = location;
    value.dataset.product = product.code;

    value.textContent = "—";

    row.append(name, value);
    list.appendChild(row);
  });

  card.append(header, list);

  if (isHQ() && location === "WAREHOUSE") {
    const initButton = document.createElement("button");

    initButton.type = "button";
    initButton.className = "stock-init-btn";
    initButton.dataset.initLocation = location;
    initButton.hidden = true;

    initButton.innerHTML = `
        <i data-lucide="package-plus"></i>
        <span>초기 재고 등록</span>
        <i data-lucide="chevron-right"></i>
    `;

    initButton.addEventListener("click", () => {
      renderInitialInventory();
    });

    card.appendChild(initButton);
  }

  return card;
}

/* ========================================
   빠른 메뉴 카드
======================================== */

function createActionCard(
  title,
  description,
  iconName,
  page
) {
  const button = document.createElement("button");

  button.type = "button";
  button.className = "action-card";

  const iconBox = document.createElement("div");
  iconBox.className = "action-icon";

  const icon = document.createElement("i");
  icon.dataset.lucide = iconName;

  iconBox.appendChild(icon);

  const label = document.createElement("span");
  label.className = "action-title";
  label.textContent = title;

  const detail = document.createElement("span");
  detail.className = "action-description";
  detail.textContent = description;

  button.append(iconBox, label, detail);

  button.addEventListener("click", () => {
    navigate(page);
  });

  return button;
}

/* ========================================
   입고 확인 현황
======================================== */

function createPendingCard() {
  const card = document.createElement("section");
  card.className = "card";

  const header = document.createElement("div");
  header.className = "card-header";

  const title = document.createElement("h2");

  title.textContent = isHQ()
    ? "물품 이동 현황"
    : "입고 확인 대기";

  const status = document.createElement("span");
  status.className = "status-chip";
  status.textContent = "수령 대기";

  header.append(title, status);

  const count = document.createElement("div");
  count.className = "summary-number";
  count.id = "pendingCount";
  count.textContent = "— 건";

  const description = document.createElement("p");
  description.className = "summary-description";

  description.textContent = isHQ()
    ? "지점 발송 및 본사 반납 현황"
    : "본사에서 발송한 물품";

  card.append(header, count, description);

  return card;
}

function createStockExportActions() {
  const actions = document.createElement("div");

  actions.className = "stock-export-actions";

  actions.innerHTML = `
    <button type="button" data-export="excel">
      <i data-lucide="file-spreadsheet"></i>
      <div>
        <strong>엑셀 다운로드</strong>
        <span>전체 재고 · XLSX</span>
      </div>
    </button>

    <button type="button" data-export="report">
      <i data-lucide="file-text"></i>
      <div>
        <strong>재고 확인서</strong>
        <span>PDF · 이미지</span>
      </div>
    </button>
  `;

  actions.querySelectorAll("[data-export]")
    .forEach(button => {
      button.addEventListener("click", async () => {
        if (!isHQ()) return;

        button.disabled = true;

        try {
          if (button.dataset.export === "excel") {
            await downloadStockExcel(inventoryCache);

            showToast("엑셀 다운로드가 완료되었습니다.");
          } else {
            renderStockReportScreen();
          }
        } catch (error) {
          console.error(error);
          showToast(error.message, true);
        } finally {
          button.disabled = false;
        }
      });
    });

  return actions;
}


/* ========================================
   홈
======================================== */

function renderHome() {
  mainContent.appendChild(
    createHeading(
      "재고현황",
      "현재 보유 재고를 확인할 수 있어요."
    )
  );
  if (isHQ()) {
    mainContent.appendChild(
      createStockExportActions()
    );
  }

  mainContent.appendChild(
    createStockCard(currentUser.location)
  );

  const actions = document.createElement("div");
  actions.className = "quick-actions";

  actions.append(
    createActionCard(
      "출고하기",
      isHQ()
        ? "서울·부산 물품 발송"
        : "설치처 물품 출고",
      "truck",
      "outbound"
    ),

    createActionCard(
      isHQ() ? "입고관리" : "입고확인",
      isHQ()
        ? "입고 및 수령 현황"
        : "본사 발송 물품 확인",
      "package-check",
      "inbound"
    )
  );

  mainContent.appendChild(actions);
  mainContent.appendChild(createPendingCard());

  if (isHQ()) {
    mainContent.append(
      createStockCard("SEOUL"),
      createStockCard("BUSAN")
    );
  }
}

/* ========================================
   재고관리
======================================== */

function renderInventory() {
  mainContent.appendChild(
    createHeading(
      "재고관리",
      "장소별 보유 재고를 확인해 주세요."
    )
  );

  const locations = isHQ()
    ? ["WAREHOUSE", "SEOUL", "BUSAN"]
    : [currentUser.location];

  locations.forEach((location) => {
    mainContent.appendChild(
      createStockCard(location)
    );
  });
}

/* 초기 재고 등록 화면 */

function renderInitialInventory() {
  if (!isHQ()) return;

  const data = inventoryCache.WAREHOUSE;

  if (
    !data
    || data.initialized === true
    || PRODUCTS.some(product => data[product.code] !== 0)
  ) {
    showToast("초기 재고를 등록할 수 없습니다.", true);
    return;
  }

  mainContent.replaceChildren();

  const back = document.createElement("button");

  back.type = "button";
  back.className = "page-back";

  back.innerHTML = `
        <i data-lucide="arrow-left"></i>
        <span>뒤로</span>
    `;

  back.addEventListener("click", () => {
    navigate(currentPage);
  });

  mainContent.appendChild(back);

  mainContent.appendChild(
    createHeading(
      "초기 재고 등록",
      "사무실창고의 실제 보유 수량을 입력해 주세요."
    )
  );

  const form = document.createElement("form");

  form.className = "initial-stock-form";

  PRODUCTS.forEach((product) => {
    const field = document.createElement("div");

    field.className = "initial-stock-field";

    field.innerHTML = `
            <label for="initial-${product.code}">
                ${product.name}
            </label>

            <div class="initial-stock-input">
                <input
                    type="number"
                    id="initial-${product.code}"
                    name="${product.code}"
                    inputmode="numeric"
                    min="0"
                    step="1"
                    placeholder="0"
                    required
                >

                <span>${product.unit}</span>
            </div>

            ${product.code === "BAT"
      ? `<p class="initial-box-detail"
                      id="initialBatteryDetail">
                      42 EA = 1 BOX
                   </p>`
      : ""
    }
        `;

    form.appendChild(field);
  });

  const notice = document.createElement("div");

  notice.className = "initial-stock-notice";

  notice.innerHTML = `
        <i data-lucide="info"></i>

        <p>
            초기 재고는 최초 1회만 등록할 수 있어요.
            이후에는 입출고 또는 재고 조정을 통해
            변경해야 합니다.
        </p>
    `;

  const submit = document.createElement("button");

  submit.type = "submit";
  submit.className = "initial-submit-btn";
  submit.textContent = "초기 재고 등록하기";

  form.append(notice, submit);

  mainContent.appendChild(form);

  /* 배터리 실시간 박스 환산 */

  const batteryInput = form.elements.namedItem("BAT");

  batteryInput.addEventListener("input", () => {
    const quantity = batteryInput.valueAsNumber;

    $("initialBatteryDetail").textContent =
      Number.isSafeInteger(quantity) && quantity >= 0
        ? formatBatteryBox(quantity)
        : "42 EA = 1 BOX";
  });

  /* 등록 이벤트 */

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (submit.disabled || !isHQ()) return;

    const quantities = {};

    for (const product of PRODUCTS) {
      const input = form.elements.namedItem(product.code);
      const quantity = input.valueAsNumber;

      if (
        !Number.isSafeInteger(quantity)
        || quantity < 0
      ) {
        showToast(
          `${product.name} 수량을 확인해 주세요.`,
          true
        );

        return;
      }

      quantities[product.code] = quantity;
    }

    submit.disabled = true;
    submit.textContent = "등록 중...";

    const user = currentUser;

    try {
      await initializeInventory(
        quantities,
        user
      );

      if (currentUser?.uid !== user.uid) return;

      showToast("초기 재고가 등록되었습니다.");

      if (form.isConnected) {
        navigate("inventory");
      }

    } catch (error) {
      console.error(error);

      if (currentUser?.uid === user.uid) {
        showToast(
          getErrorMessage(error),
          true
        );
      }

    } finally {
      submit.disabled = false;
      submit.textContent = "초기 재고 등록하기";
    }
  });
  applyBoxQuantityInputs(form);

  refreshIcons();

  window.scrollTo(0, 0);
}

/* ========================================
   입출고 메뉴
======================================== */

function renderMovementMenu(type) {
  const inbound = type === "inbound";
  const role = isHQ() ? "HQ" : "BRANCH";

  const actions = inbound
    ? INBOUND_ACTIONS[role]
    : OUTBOUND_ACTIONS[role];

  mainContent.appendChild(
    createHeading(
      inbound ? "입고관리" : "출고관리",
      inbound
        ? "어떤 물품을 입고하시나요?"
        : "물품을 어디로 보내시나요?"
    )
  );

  const list = document.createElement("div");
  list.className = "movement-list";

  actions.forEach((action) => {
    const button = document.createElement("button");

    button.type = "button";
    button.className = "movement-item";

    button.innerHTML = `
            <div class="movement-icon">
                <i data-lucide="${action.icon}"></i>
            </div>

            <div class="movement-info">
                <span class="movement-title">
                    ${action.title}
                </span>

                <span class="movement-description">
                    ${action.description}
                </span>
            </div>

            <i class="movement-arrow"
               data-lucide="chevron-right"></i>
        `;

    button.addEventListener("click", () => {
      openMovementAction(action);
    });

    list.appendChild(button);
  });

  mainContent.appendChild(list);

  refreshIcons();
}

/* 입출고 상세 화면 */

function openMovementAction(action) {
  mainContent.replaceChildren();

  const back = document.createElement("button");

  back.type = "button";
  back.className = "page-back";

  back.innerHTML = `
        <i data-lucide="arrow-left"></i>
        <span>뒤로</span>
    `;

  back.addEventListener("click", () => {
    navigate(currentPage);
  });

  mainContent.appendChild(back);

  switch (action.id) {

    case "transfer":
    case "install":
    case "return":
      renderOutboundForm(action);
      break;
    case "import":
    case "recovery":
      renderInboundForm(action);
      break;

    case "transfer-receive":
    case "return-receive":
      renderPendingShipments();
      break;
    default:
      renderPlaceholder(
        action.title,
        action.description,
        action.icon
      );
      break;
  }

  refreshIcons();

  window.scrollTo(0, 0);
}

/* ========================================
   신규 입고 및 설치처 회수 화면
======================================== */

function renderInboundForm(action) {

  const isImport = action.id === "import";

  const operationId = crypto.randomUUID();

  const locations = isHQ() && !isImport
    ? ["WAREHOUSE", "SEOUL", "BUSAN"]
    : [currentUser.location];

  mainContent.appendChild(
    createHeading(action.title, action.description)
  );

  const form = document.createElement("form");

  form.className = "outbound-form";

  form.innerHTML = `
        <div class="outbound-field">
            <label for="inboundLocation">입고 장소</label>

            <select
                id="inboundLocation"
                class="outbound-select"
                ${locations.length === 1 ? "disabled" : ""}
            >
                ${locations.map(location => `
                    <option value="${location}">
                        ${LOCATION_LABEL[location]}
                    </option>
                `).join("")}
            </select>
        </div>

        <div class="outbound-field">
            <label for="inboundSource">
                ${isImport ? "입고처" : "회수 설치처"}
            </label>

            <input
                type="text"
                id="inboundSource"
                class="outbound-text-input"
                value="${isImport ? "중국 수입" : ""}"
                placeholder="입고처명을 입력해 주세요"
                maxlength="100"
                required
            >
        </div>
        ${!isImport ? `
    <div class="outbound-field">
        <label>회수 구분</label>

        <div class="recovery-type">

            <label class="recovery-option">
                <input type="radio"
                       name="recoveryType"
                       value="NORMAL"
                       checked>

                <div>
                    <i data-lucide="package-check"></i>
                    <strong>정상 회수</strong>
                    <span>재출고 가능</span>
                </div>
            </label>

            <label class="recovery-option recovery-option--defective">
                <input type="radio"
                       name="recoveryType"
                       value="DEFECTIVE">

                <div>
                    <i data-lucide="package-x"></i>
                    <strong>불량 회수</strong>
                    <span>별도 재고 관리</span>
                </div>
            </label>

        </div>
    </div>
` : ""}

        <section class="outbound-products">

            <h2>입고 물품</h2>

            ${PRODUCTS.map(product => `
                <div class="outbound-product-row">

                    <div class="outbound-product-info">
                        <strong>${product.name}</strong>

                        <span
                            class="outbound-available"
                            data-inbound-stock="${product.code}"
                        ></span>
                    </div>

                    <div class="outbound-quantity">
                        <input
                            type="number"
                            name="${product.code}"
                            value="0"
                            min="0"
                            step="1"
                            inputmode="numeric"
                            required
                        >

                        <span>${product.unit}</span>
                    </div>
                </div>
            `).join("")}

            <div
                id="inboundBatteryDetail"
                class="outbound-battery-detail"
            >
                42 EA = 1 BOX
            </div>

        </section>

        <div class="outbound-field">
            <label for="inboundMemo" id="inboundMemoLabel">
    비고 <small>선택</small>
</label>

            <textarea
                id="inboundMemo"
                class="outbound-textarea"
                maxlength="500"
                rows="3"
                placeholder="특이사항을 입력해 주세요."
            ></textarea>
        </div>

        <div class="outbound-notice">
            <i data-lucide="info"></i>
            <p id="inboundNotice">
    등록한 수량만큼 해당 장소의 재고가 증가합니다.
</p>
        </div>

        <button
            type="submit"
            class="outbound-submit-btn"
        >
            입고 등록하기
        </button>
    `;

  mainContent.appendChild(form);

  form.querySelectorAll("select").forEach(select => {
    createCustomSelect(select);
  });

  const locationSelect = $("inboundLocation");
  const submit = form.querySelector("[type='submit']");

  let submitting = false;
  function isDefectiveRecovery() {
    return !isImport
      && form.querySelector(
        '[name="recoveryType"]:checked'
      )?.value === "DEFECTIVE";
  }

  function updateRecoveryType() {

    const defective = isDefectiveRecovery();

    const memo = $("inboundMemo");
    const memoLabel = $("inboundMemoLabel");
    const notice = $("inboundNotice");

    memo.required = defective;

    memoLabel.innerHTML = defective
      ? '불량 사유 <small class="required-label">필수</small>'
      : '비고 <small>선택</small>';

    memo.placeholder = defective
      ? "기기 불량 증상 및 회수 사유를 입력해 주세요."
      : "특이사항을 입력해 주세요.";

    notice.textContent = defective
      ? "불량 재고로 입고되며 정상 출고 수량에는 포함되지 않습니다."
      : "등록한 수량만큼 해당 장소의 재고가 증가합니다.";

    form.classList.toggle(
      "is-defective-recovery",
      defective
    );

    updateStock();
  }

  form.querySelectorAll('[name="recoveryType"]')
    .forEach(input => {
      input.addEventListener(
        "change",
        updateRecoveryType
      );
    });

  function updateStock() {

    const stock = inventoryCache[locationSelect.value];

    const defective = isDefectiveRecovery();

    const targetStock = defective
      ? stock?.defective
      : stock;

    form.querySelectorAll("[data-inbound-stock]")
      .forEach(element => {

        const code = element.dataset.inboundStock;

        element.textContent = targetStock
          ? `${defective ? "현재 불량" : "현재"} ${
            formatQuantity(targetStock[code], code)
          }`
          : "재고 확인 중";

        element.classList.toggle(
          "is-defective",
          defective
        );
      });

    submit.disabled = !targetStock || submitting;

    if (!submitting) {
      submit.textContent = defective
        ? "불량 회수 등록하기"
        : "입고 등록하기";
    }
  }

  locationSelect.addEventListener("change", updateStock);

  form.addEventListener("inventory-updated", updateStock);

  form.elements.namedItem("BAT")
    .addEventListener("input", event => {

      $("inboundBatteryDetail").textContent =
        formatBatteryBox(event.target.valueAsNumber);
    });

  form.addEventListener("submit", async event => {

    event.preventDefault();

    if (submitting || !currentUser) return;

    const user = currentUser;

    const items = Object.fromEntries(
      PRODUCTS.map(product => [
        product.code,
        form.elements.namedItem(product.code).valueAsNumber
      ])
    );

    const data = {
      operationId,
      type: isImport
        ? "IMPORT"
        : isDefectiveRecovery()
          ? "DEFECTIVE_IN"
          : "RECOVERY_IN",
      location: locationSelect.value,
      sourceName: $("inboundSource").value.trim(),
      memo: $("inboundMemo").value.trim(),
      items
    };

    submitting = true;

    closeCustomDropdowns();

    const controls = [...form.elements];
    const states = controls.map(control => control.disabled);

    controls.forEach(control => {
      control.disabled = true;
    });

    submit.textContent = "등록 중...";

    try {

      await registerInbound(data, user);

      if (currentUser?.uid !== user.uid) return;

      showToast(
        data.type === "DEFECTIVE_IN"
          ? "불량 재고로 입고되었습니다."
          : "입고가 등록되었습니다."
      );

      if (form.isConnected) {
        navigate("home");
      }

    } catch (error) {

      if (currentUser?.uid === user.uid) {
        showToast(getErrorMessage(error), true);
      }

    } finally {

      submitting = false;

      controls.forEach((control, index) => {
        control.disabled = states[index];
      });

      submit.textContent = "입고 등록하기";

      if (form.isConnected) {
        updateStock();
      }
    }
  });

  updateStock();
  applyBoxQuantityInputs(form);
  refreshIcons();
}

/* ========================================
   입고 대기 목록
======================================== */

function renderPendingShipments() {

  mainContent.appendChild(
    createHeading(
      "입고 확인",
      "수령한 물품의 수량을 확인해 주세요."
    )
  );

  const list = document.createElement("div");

  list.id = "pendingShipmentList";
  list.className = "pending-shipment-list";

  mainContent.appendChild(list);

  renderPendingShipmentList(list);
}

function renderPendingShipmentList(list) {

  list.replaceChildren();

  if (!pendingShipments.length) {

    list.innerHTML = `
            <div class="shipment-empty">
                <i data-lucide="package-check"></i>
                <strong>입고 대기 물품이 없어요</strong>
                <span>새로운 물품이 발송되면 여기에 표시됩니다.</span>
            </div>
        `;

    refreshIcons();
    return;
  }

  pendingShipments.forEach(shipment => {

    const card = document.createElement("button");

    card.type = "button";
    card.className = "pending-shipment-item";

    card.innerHTML = `
            <div class="shipment-item-header">
                <span class="shipment-status">
                    확인 대기
                </span>

                <i data-lucide="chevron-right"></i>
            </div>

            <div class="shipment-route">
                <strong>${LOCATION_LABEL[shipment.from]}</strong>

                <i data-lucide="arrow-right"></i>

                <strong>${LOCATION_LABEL[shipment.to]}</strong>
            </div>

            <div class="shipment-items-summary">
                ${PRODUCTS
      .filter(product => shipment.items[product.code] > 0)
      .map(product => `
                        <span>
                            ${product.name}
                            ${formatQuantity(
        shipment.items[product.code],
        product.code
      )}
                        </span>
                    `).join("")}
            </div>

            <div class="shipment-date"></div>
        `;

    card.querySelector(".shipment-date").textContent =
      shipment.sentAt?.toDate()
        .toLocaleString("ko-KR") || "";

    card.addEventListener("click", () => {
      renderShipmentReceiveForm(shipment);
    });

    list.appendChild(card);
  });

  refreshIcons();
}
/* ========================================
   실수령 수량 확인
======================================== */

function renderShipmentReceiveForm(shipment) {

  mainContent.replaceChildren();

  const back = document.createElement("button");

  back.type = "button";
  back.className = "page-back";

  back.innerHTML = `
        <i data-lucide="arrow-left"></i>
        <span>뒤로</span>
    `;

  back.addEventListener("click", () => {
    openMovementAction({
      id: isHQ()
        ? "return-receive"
        : "transfer-receive"
    });
  });

  mainContent.appendChild(back);

  mainContent.appendChild(
    createHeading(
      "물품 수령 확인",
      "실제로 받은 수량을 입력해 주세요."
    )
  );

  const form = document.createElement("form");

  form.className = "outbound-form shipment-receive-form";

  form.innerHTML = `
        <div class="shipment-route receive-route">

            <strong>${LOCATION_LABEL[shipment.from]}</strong>

            <i data-lucide="arrow-right"></i>

            <strong>${LOCATION_LABEL[shipment.to]}</strong>

        </div>

        <section class="outbound-products">

            <div class="receive-table-header">
                <span>품목</span>
                <span>발송</span>
                <span>실수령</span>
            </div>

            ${PRODUCTS.map(product => `
                <div class="receive-product-row">

                    <strong>${product.name}</strong>

                    <span class="receive-sent-quantity">
                        ${shipment.items[product.code]}
                        <small>${product.unit}</small>
                    </span>

                    <div class="outbound-quantity">
                        <input
                            type="number"
                            name="${product.code}"
                            value="${shipment.items[product.code]}"
                            min="0"
                            step="1"
                            inputmode="numeric"
                            required
                        >
                    </div>
                </div>
            `).join("")}

        </section>

        <div class="outbound-field">
            <label for="receiveMemo">수령 비고</label>

            <textarea
                id="receiveMemo"
                class="outbound-textarea"
                maxlength="500"
                rows="3"
                placeholder="수량 불일치 또는 특이사항"
            ></textarea>
        </div>

        <div
            id="receiveNotice"
            class="outbound-notice receive-notice"
        >
            <i data-lucide="info"></i>
            <p></p>
        </div>

        <button
            type="submit"
            class="outbound-submit-btn"
        >
            입고 확인하기
        </button>
    `;

  mainContent.appendChild(form);

  const submit = form.querySelector("[type='submit']");
  const memoInput = $("receiveMemo");

  let submitting = false;

  function getItems() {

    return Object.fromEntries(
      PRODUCTS.map(product => [
        product.code,
        form.elements.namedItem(product.code).valueAsNumber
      ])
    );
  }

  function updateReceiveStatus() {

    const items = getItems();

    const valid = Object.values(items).every(
      quantity => Number.isSafeInteger(quantity)
        && quantity >= 0
    );

    const matched = valid && PRODUCTS.every(
      product =>
        items[product.code] === shipment.items[product.code]
    );

    PRODUCTS.forEach(product => {

      const input = form.elements.namedItem(product.code);

      const mismatch =
        items[product.code] !== shipment.items[product.code];

      input.classList.toggle("is-mismatch", mismatch);

      const boxControl = input.parentElement.nextElementSibling;

      if (boxControl?.classList.contains("box-quantity-control")) {

        boxControl.classList.toggle(
          "is-mismatch",
          mismatch
        );
      }
    });

    const notice = $("receiveNotice");

    notice.classList.toggle("is-mismatch", !matched);

    notice.querySelector("p").textContent = matched
      ? "발송 수량과 실수령 수량이 일치합니다."
      : "수량 불일치 시 재고 반영이 보류됩니다.";

    memoInput.required = !matched;

    submit.textContent = matched
      ? "입고 확인하기"
      : "수량 불일치 신고하기";

    submit.disabled = !valid || submitting;
  }

  form.addEventListener("input", updateReceiveStatus);

  form.addEventListener("submit", async event => {

    event.preventDefault();

    if (submitting || !currentUser) return;

    const user = currentUser;
    const items = getItems();
    const memo = memoInput.value.trim();

    submitting = true;

    const controls = [...form.elements];

    controls.forEach(control => {
      control.disabled = true;
    });

    submit.textContent = "처리 중...";

    try {

      const status = await confirmShipment(
        shipment.id,
        items,
        memo,
        user
      );

      if (currentUser?.uid !== user.uid) return;

      showToast(
        status === "COMPLETED"
          ? "입고가 완료되었습니다."
          : "수량 불일치가 등록되었습니다."
      );

      if (form.isConnected) {
        navigate("home");
      }

    } catch (error) {

      if (currentUser?.uid === user.uid) {
        showToast(getErrorMessage(error), true);
      }

    } finally {

      submitting = false;

      controls.forEach(control => {
        control.disabled = false;
      });

      if (form.isConnected) {
        updateReceiveStatus();
      }
    }
  });

  updateReceiveStatus();
  applyBoxQuantityInputs(form);
  refreshIcons();

  window.scrollTo(0, 0);
}
/* ========================================
   출고 등록 화면
======================================== */

function renderOutboundForm(action) {

  const isInstall = action.id === "install";
  const isTransfer = action.id === "transfer";
  const isReturn = action.id === "return";

  const hq = isHQ();
  const operationId = crypto.randomUUID();

  let submitting = false;

  if (
    (isTransfer && !hq)
    || (isReturn && hq)
  ) {
    showToast("접근 권한이 없습니다.", true);
    navigate("outbound");
    return;
  }

  mainContent.appendChild(
    createHeading(
      action.title,
      action.description
    )
  );

  const form = document.createElement("form");

  form.className = "outbound-form";

  /* 출고 장소 */

  const locations = isInstall && hq
    ? ["WAREHOUSE", "SEOUL", "BUSAN"]
    : [currentUser.location];

  form.innerHTML = `
        <div class="outbound-field">
            <label for="outboundLocation">
                출고 장소
            </label>

            <select
                id="outboundLocation"
                name="location"
                class="outbound-select"
                ${locations.length === 1 ? "disabled" : ""}
            >
                ${locations.map(location => `
                    <option value="${location}">
                        ${LOCATION_LABEL[location]}
                    </option>
                `).join("")}
            </select>
        </div>

        ${isTransfer ? `
            <div class="outbound-field">
                <label for="outboundDestination">
                    입고 장소
                </label>

                <select
                    id="outboundDestination"
                    class="outbound-select"
                    required
                >
                    <option value="">지점 선택</option>
                    <option value="SEOUL">서울</option>
                    <option value="BUSAN">부산</option>
                </select>
            </div>
        ` : ""}

        ${isReturn ? `
            <div class="outbound-field">
                <label>입고 장소</label>

                <div class="outbound-fixed-value">
                    사무실창고
                </div>
            </div>
        ` : ""}

        ${isInstall ? `
            <div class="outbound-field">
                <label for="outboundStore">
                    설치처명
                </label>

                <input
                    type="text"
                    id="outboundStore"
                    class="outbound-text-input"
                    placeholder="매장명을 입력해 주세요"
                    maxlength="100"
                    required
                >
            </div>

            <div class="outbound-field">
                <label>출고 구분</label>

                <div class="outbound-radio-group">

                    <label>
                        <input
                            type="radio"
                            name="installType"
                            value="NEW"
                            checked
                        >
                        <span>신규 설치</span>
                    </label>

                    <label>
                        <input
                            type="radio"
                            name="installType"
                            value="ADDITIONAL"
                        >
                        <span>추가 설치</span>
                    </label>

                    <label>
                        <input
                            type="radio"
                            name="installType"
                            value="REPLACE"
                        >
                        <span>교체</span>
                    </label>

                </div>
            </div>
        ` : ""}

        <section class="outbound-products">

            <h2>출고 물품</h2>

            ${PRODUCTS.map(product => `
                <div class="outbound-product-row">

                    <div class="outbound-product-info">
                        <strong>${product.name}</strong>

                        <span
                            class="outbound-available"
                            data-available="${product.code}"
                        >
                            보유 재고 확인 중
                        </span>
                    </div>

                    <div class="outbound-quantity">

                        <input
                            type="number"
                            name="${product.code}"
                            value="0"
                            min="0"
                            step="1"
                            inputmode="numeric"
                            required
                        >

                        <span>${product.unit}</span>

                    </div>

                </div>

                ${product.code === "BAT" ? `
                    <div
                        class="outbound-battery-detail"
                        id="outboundBatteryDetail"
                    >
                        42 EA = 1 BOX
                    </div>
                ` : ""}
            `).join("")}

        </section>

        <div class="outbound-field">
            <label for="outboundMemo">
                비고 <small>선택</small>
            </label>

            <textarea
                id="outboundMemo"
                class="outbound-textarea"
                maxlength="500"
                rows="3"
                placeholder="특이사항을 입력해 주세요."
            ></textarea>
        </div>

        <div class="outbound-notice">
            <i data-lucide="info"></i>
            <p id="outboundNoticeText"></p>
        </div>

        <button
            type="submit"
            class="outbound-submit-btn"
        >
            ${isReturn ? "반납 등록하기" : "출고 등록하기"}
        </button>
    `;

  mainContent.appendChild(form);

  /* 커스텀 드롭다운 적용 */

  form.querySelectorAll("select").forEach(select => {
    createCustomSelect(select);
  });

  const locationSelect = $("outboundLocation");

  const submit = form.querySelector(
    ".outbound-submit-btn"
  );

  /* 출고 장소별 재고 표시 */

  function updateAvailableStock() {

    const location = locationSelect.value;
    const stock = inventoryCache[location];

    PRODUCTS.forEach(product => {

      const available = form.querySelector(
        `[data-available="${product.code}"]`
      );

      const input = form.elements.namedItem(
        product.code
      );

      const quantity = stock?.[product.code];

      if (
        Number.isSafeInteger(quantity)
        && quantity >= 0
      ) {

        available.textContent =
          `보유 ${formatQuantity(quantity, product.code)}`;

        input.max = quantity;

      } else {

        available.textContent = "재고 확인 중";

        input.removeAttribute("max");
      }

      input.disabled = !stock || submitting;
    });

    $("outboundNoticeText").textContent =
      isInstall
        ? `${LOCATION_LABEL[location]} 재고에서 즉시 차감됩니다.`
        : "발송 재고는 즉시 차감되며, 수령 확인 후 입고 재고에 반영됩니다.";

    submit.disabled = !stock || submitting;
  }

  /* 출고 장소 변경 */

  locationSelect.addEventListener("change", () => {

    PRODUCTS.forEach(product => {
      form.elements.namedItem(product.code).value = 0;
    });

    $("outboundBatteryDetail").textContent =
      "42 EA = 1 BOX";

    form.dispatchEvent(
      new Event("box-quantity-reset")
    );

    updateAvailableStock();
  });

  /* 배터리 박스 환산 */

  form.elements.namedItem("BAT")
    .addEventListener("input", event => {

      const quantity = event.target.valueAsNumber;

      $("outboundBatteryDetail").textContent =
        Number.isSafeInteger(quantity) && quantity >= 0
          ? formatBatteryBox(quantity)
          : "42 EA = 1 BOX";
    });

  /* 실시간 재고 업데이트 연결 */

  form.addEventListener(
    "inventory-updated",
    updateAvailableStock
  );

  updateAvailableStock();

  /* 출고 등록 */

  form.addEventListener("submit", async event => {

    event.preventDefault();

    if (submitting || !currentUser) return;

    const user = currentUser;
    const location = locationSelect.value;

    const items = {};

    for (const product of PRODUCTS) {

      const input = form.elements.namedItem(
        product.code
      );

      const quantity = input.valueAsNumber;

      if (
        !Number.isSafeInteger(quantity)
        || quantity < 0
      ) {
        showToast(
          `${product.name} 수량을 확인해 주세요.`,
          true
        );

        return;
      }

      items[product.code] = quantity;
    }

    if (!Object.values(items).some(quantity => quantity > 0)) {
      showToast("출고할 물품을 입력해 주세요.", true);
      return;
    }

    const memo = $("outboundMemo").value.trim();

    const data = isInstall
      ? {
        operationId,
        location,
        storeName: $("outboundStore").value.trim(),
        installType: form.elements.namedItem("installType").value,
        items,
        memo
      }
      : {
        operationId,
        type: isTransfer ? "TRANSFER" : "RETURN",
        from: location,
        to: isTransfer
          ? $("outboundDestination").value
          : "WAREHOUSE",
        items,
        memo
      };

    submitting = true;

    closeCustomDropdowns();

    const controls = [...form.elements];

    const previousStates = controls.map(
      control => control.disabled
    );

    controls.forEach(control => {
      control.disabled = true;
    });

    submit.textContent = "등록 중...";

    try {

      let transactionId = null;

      if (isInstall) {

        transactionId = await registerInstallOutbound(
          data,
          user
        );

      } else {

        transactionId = await registerShipment(
          data,
          user
        );
      }

      /* 이력 ID 반환값이 없는 경우 대비 */

      transactionId = transactionId || operationId;

      if (currentUser?.uid !== user.uid) return;

      showToast(
        isReturn
          ? "반납이 등록되었습니다."
          : "출고가 등록되었습니다."
      );

      if (!form.isConnected) return;

      /* 본사 설치처 및 지점 출고 확인서 */

      if (
        (isInstall || isTransfer)
        && user.role === "HQ"
      ) {

        try {

          const record = await getTransactionById(
            transactionId
          );

          if (
            currentUser?.uid !== user.uid
            || !form.isConnected
          ) {
            return;
          }

          renderInvoiceScreen(record, true);

        } catch (invoiceError) {

          console.error(
            "[확인서 조회 실패]",
            invoiceError
          );

          if (
            currentUser?.uid === user.uid
            && form.isConnected
          ) {

            showToast(
              "출고는 완료되었습니다. 내역에서 확인서를 발급해 주세요."
            );

            navigate("history");
          }
        }

      } else {

        navigate("home");
      }

    } catch (error) {

      console.error("[출고 등록 실패]", error);

      if (currentUser?.uid === user.uid) {
        showToast(getErrorMessage(error), true);
      }

    } finally {

      submitting = false;

      controls.forEach((control, index) => {
        control.disabled = previousStates[index];
      });

      submit.textContent = isReturn
        ? "반납 등록하기"
        : "출고 등록하기";

      if (form.isConnected) {
        updateAvailableStock();
      }
    }
  });

  applyBoxQuantityInputs(form);

  refreshIcons();
}

/* ========================================
   입출고 내역 공통 함수
======================================== */

function escapeHTML(value) {

  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}


function getHistoryType(record) {

  return TRANSACTION_TYPES[record.type] || {
    label: "기타 재고 변동",
    direction: "OTHER",
    icon: "package"
  };
}


function getHistoryDate(record) {

  return record.createdAt?.toDate() || null;
}


function formatHistoryDate(date) {

  if (!date) return "등록 시간 확인 중";

  return date.toLocaleDateString("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "long",
    day: "numeric",
    weekday: "long"
  });
}


function formatHistoryTime(date) {

  if (!date) return "—";

  return date.toLocaleTimeString("ko-KR", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
}


function formatHistoryFullDate(date) {

  if (!date) return "등록 시간 확인 중";

  return date.toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    hour12: false
  });
}


function getHistoryLocationName(location) {

  if (!isHQ() && location === "WAREHOUSE") {
    return "본사";
  }

  return LOCATION_LABEL[location] || "—";
}


function getHistoryDescription(record) {

  const location = getHistoryLocationName(
    record.location
  );

  if (record.destination) {

    return `${location} → ${
      getHistoryLocationName(record.destination)
    }`;
  }

  if (record.source) {

    return `${
      getHistoryLocationName(record.source)
    } → ${location}`;
  }

  if (record.storeName) {

    return `${location} · ${record.storeName}`;
  }

  if (record.sourceName) {

    return `${location} · ${record.sourceName}`;
  }

  return location;
}


function resetHistoryFilters() {

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "numeric"
  }).formatToParts(new Date());

  historyYear = Number(
    parts.find(part => part.type === "year").value
  );

  historyMonth = Number(
    parts.find(part => part.type === "month").value
  );

  historyLocation = "ALL";
  historyDirection = "ALL";
  historyKeyword = "";
}


/* ========================================
   내역 실시간 리스너
======================================== */

function stopHistoryListener() {

  historyRevision++;

  if (historyListener) {

    historyListener();
    historyListener = null;
  }
}


function startHistoryListener() {

  stopHistoryListener();

  if (!currentUser) return;

  const revision = historyRevision;
  const uid = currentUser.uid;

  historyRecords = [];
  historyLoading = true;
  historyError = "";

  renderHistoryList();

  historyListener = watchTransactions(
    currentUser,
    historyYear,
    historyMonth,

    records => {

      if (
        revision !== historyRevision
        || currentUser?.uid !== uid
      ) {
        return;
      }

      historyRecords = records;
      historyLoading = false;
      historyError = "";

      renderHistoryList();
    },

    error => {

      if (
        revision !== historyRevision
        || currentUser?.uid !== uid
      ) {
        return;
      }

      console.error("[내역 조회 실패]", error);

      historyRecords = [];
      historyLoading = false;
      historyError = getErrorMessage(error);

      renderHistoryList();

      showToast(historyError, true);
    }
  );
}


/* ========================================
   월 변경
======================================== */

function changeHistoryMonth(offset) {

  const date = new Date(
    Date.UTC(
      historyYear,
      historyMonth - 1 + offset,
      1
    )
  );

  historyYear = date.getUTCFullYear();
  historyMonth = date.getUTCMonth() + 1;

  const label = $("historyMonthLabel");

  if (label) {

    label.textContent =
      `${historyYear}년 ${historyMonth}월`;
  }

  startHistoryListener();
}


/* ========================================
   내역 필터링
======================================== */

function getFilteredHistory() {

  const keyword = historyKeyword
    .trim()
    .toLowerCase();

  return historyRecords.filter(record => {

    const type = getHistoryType(record);

    if (
      historyLocation !== "ALL"
      && record.location !== historyLocation
    ) {
      return false;
    }

    if (
      historyDirection !== "ALL"
      && type.direction !== historyDirection
    ) {
      return false;
    }

    if (!keyword) return true;

    const searchText = [
      type.label,
      getHistoryDescription(record),
      record.storeName,
      record.sourceName,
      record.memo,
      record.createdByName
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    return searchText.includes(keyword);
  });
}

/* ========================================
   입출고 내역 화면
======================================== */

function renderHistory() {

  mainContent.appendChild(
    createHeading(
      "입출고 내역",
      "물품의 이동 기록을 확인하세요."
    )
  );

  const section = document.createElement("section");

  section.className = "history-section";

  section.innerHTML = `

        <div class="history-month">

            <button
                type="button"
                id="historyPrevMonth"
                aria-label="이전 달"
            >
                <i data-lucide="chevron-left"></i>
            </button>

            <strong id="historyMonthLabel">
                ${historyYear}년 ${historyMonth}월
            </strong>

            <button
                type="button"
                id="historyNextMonth"
                aria-label="다음 달"
            >
                <i data-lucide="chevron-right"></i>
            </button>

        </div>

        ${isHQ() ? `

            <div class="history-location">

                <select id="historyLocation">

                    <option value="ALL">
                        전체 지역
                    </option>

                    <option value="WAREHOUSE">
                        사무실창고
                    </option>

                    <option value="SEOUL">
                        서울
                    </option>

                    <option value="BUSAN">
                        부산
                    </option>

                </select>

            </div>

        ` : ""}

        <div class="history-tabs">

            <button type="button" data-direction="ALL">
                전체
            </button>

            <button type="button" data-direction="IN">
                입고
            </button>

            <button type="button" data-direction="OUT">
                출고
            </button>

        </div>

        <div class="history-search">

            <i data-lucide="search"></i>

            <input
                type="search"
                id="historySearch"
                placeholder="설치처명, 입고처, 비고 검색"
                autocomplete="off"
            >

        </div>

        <div class="history-summary">

            <div>
                <span>전체 내역</span>
                <strong id="historyTotal">—</strong>
            </div>

            <div>
                <span>입고</span>
                <strong id="historyInbound">—</strong>
            </div>

            <div>
                <span>출고</span>
                <strong id="historyOutbound">—</strong>
            </div>

        </div>

        <div
            id="historyList"
            class="history-list"
        ></div>

    `;

  mainContent.appendChild(section);

  $("historyPrevMonth").addEventListener(
    "click",
    () => changeHistoryMonth(-1)
  );

  $("historyNextMonth").addEventListener(
    "click",
    () => changeHistoryMonth(1)
  );

  const locationSelect = $("historyLocation");

  if (locationSelect) {

    locationSelect.value = historyLocation;

    createCustomSelect(locationSelect);

    locationSelect.addEventListener("change", () => {

      historyLocation = locationSelect.value;

      renderHistoryList();
    });
  }

  const tabs = section.querySelectorAll(
    "[data-direction]"
  );

  function updateTabs() {

    tabs.forEach(tab => {

      tab.classList.toggle(
        "is-active",
        tab.dataset.direction === historyDirection
      );
    });
  }

  tabs.forEach(tab => {

    tab.addEventListener("click", () => {

      historyDirection = tab.dataset.direction;

      updateTabs();

      renderHistoryList();
    });
  });

  const search = $("historySearch");

  search.value = historyKeyword;

  search.addEventListener("input", () => {

    historyKeyword = search.value;

    renderHistoryList();
  });

  updateTabs();

  startHistoryListener();

  refreshIcons();
}
function renderStockReportScreen() {
  if (!isHQ()) return;

  const report = createStockReport(inventoryCache);

  mainContent.replaceChildren();

  const back = document.createElement("button");

  back.type = "button";
  back.className = "page-back";

  back.innerHTML = `
    <i data-lucide="arrow-left"></i>
    <span>뒤로</span>
  `;

  back.addEventListener("click", () => {
    navigate("home");
  });

  mainContent.append(
    back,
    createHeading(
      "전체 재고 확인서",
      "현재 보유 재고를 저장하거나 공유할 수 있어요."
    )
  );

  const preview = document.createElement("div");
  preview.className = "stock-report-preview";

  preview.appendChild(report);
  mainContent.appendChild(preview);

  const actions = document.createElement("div");
  actions.className = "invoice-actions";

  actions.innerHTML = `
    <button type="button"
            class="invoice-kakao-btn"
            data-action="share"
            disabled>
      <i data-lucide="message-circle"></i>
      <span>공유 이미지 준비 중...</span>
    </button>

    <div class="invoice-download-grid">
      <button type="button" data-action="png">
        <i data-lucide="image"></i>
        이미지 저장
      </button>

      <button type="button" data-action="pdf">
        <i data-lucide="file-text"></i>
        PDF 저장
      </button>
    </div>

    <button type="button"
            class="invoice-confirm-btn"
            data-action="confirm">
      확인
    </button>
  `;

  mainContent.appendChild(actions);

  const shareButton = actions.querySelector(
    '[data-action="share"]'
  );

  let shareFile = null;

  createReportFile(report)
    .then(file => {
      if (!report.isConnected) return;

      shareFile = file;
      shareButton.disabled = false;

      shareButton.querySelector("span").textContent =
        "카카오톡 공유하기";
    })
    .catch(error => {
      console.error(error);

      shareButton.querySelector("span").textContent =
        "공유 이미지 생성 실패";
    });

  actions.querySelectorAll("[data-action]")
    .forEach(button => {
      button.addEventListener("click", async () => {
        const action = button.dataset.action;

        if (action === "confirm") {
          navigate("home");
          return;
        }

        button.disabled = true;

        try {
          if (action === "png") {
            await downloadStockPNG(report);
          }

          if (action === "pdf") {
            await downloadStockPDF(report);
          }

          if (action === "share" && shareFile) {
            if (
              navigator.share &&
              navigator.canShare?.({ files: [shareFile] })
            ) {
              await navigator.share({
                files: [shareFile]
              });
            } else {
              downloadFile(shareFile);

              showToast(
                "저장된 이미지를 카카오톡에 첨부해 주세요."
              );
            }
          }
        } catch (error) {
          if (error.name !== "AbortError") {
            showToast(error.message, true);
          }
        } finally {
          button.disabled = false;
        }
      });
    });

  refreshIcons();
  window.scrollTo(0, 0);
}

/* ========================================
   출고 확인서 화면
======================================== */

function renderInvoiceScreen(record, completed = false) {

  mainContent.replaceChildren();

  const back = document.createElement("button");

  back.type = "button";
  back.className = "page-back";

  back.innerHTML = `
        <i data-lucide="arrow-left"></i>
        <span>뒤로</span>
    `;

  back.addEventListener("click", () => {

    if (completed) {

      navigate("home");

    } else {

      renderHistoryDetail(record);
    }
  });

  mainContent.appendChild(back);

  if (completed) {

    const complete = document.createElement("div");

    complete.className = "invoice-complete";

    complete.innerHTML = `

            <div class="invoice-complete-icon">
                <i data-lucide="check"></i>
            </div>

            <h1>출고가 완료되었어요</h1>

            <p>
                ${LOCATION_LABEL[record.location]}
                재고에 정상적으로 반영되었습니다.
            </p>

        `;

    mainContent.appendChild(complete);

  } else {

    mainContent.appendChild(
      createHeading(
        "출고 확인서",
        "출고 기록을 저장하거나 공유할 수 있어요."
      )
    );
  }

  const invoice = createInvoice(record);

  const preview = document.createElement("div");

  preview.className = "invoice-preview";

  preview.appendChild(invoice);

  mainContent.appendChild(preview);

  const actions = document.createElement("div");

  actions.className = "invoice-actions";

  actions.innerHTML = `

        <button
            type="button"
            class="invoice-kakao-btn"
            data-action="share"
            disabled
        >
            <i data-lucide="message-circle"></i>
            <span>공유 이미지 준비 중...</span>
        </button>

        <div class="invoice-download-grid">

            <button
                type="button"
                data-action="png"
            >
                <i data-lucide="image"></i>
                이미지 저장
            </button>

            <button
                type="button"
                data-action="pdf"
            >
                <i data-lucide="file-text"></i>
                PDF 저장
            </button>

        </div>

        <button
            type="button"
            class="invoice-confirm-btn"
            data-action="confirm"
        >
            확인
        </button>

    `;

  mainContent.appendChild(actions);

  const shareButton = actions.querySelector(
    '[data-action="share"]'
  );

  let shareFile = null;

  prepareInvoiceShare(invoice, record)

    .then(file => {

      if (!invoice.isConnected) return;

      shareFile = file;

      shareButton.disabled = false;

      shareButton.querySelector("span").textContent =
        "카카오톡 공유하기";
    })

    .catch(error => {

      console.error(error);

      shareButton.querySelector("span").textContent =
        "공유 이미지 생성 실패";
    });

  actions.querySelectorAll("[data-action]")
    .forEach(button => {

      button.addEventListener("click", async () => {

        const action = button.dataset.action;

        if (action === "confirm") {

          navigate("home");
          return;
        }

        button.disabled = true;

        try {

          if (action === "png") {

            await downloadInvoicePNG(
              invoice,
              record
            );

          } else if (action === "pdf") {

            await downloadInvoicePDF(
              invoice,
              record
            );

          } else if (action === "share") {

            if (!shareFile) {

              throw new Error(
                "공유 이미지 준비 중입니다."
              );
            }

            const result = await shareInvoice(
              shareFile
            );

            if (result === "DOWNLOADED") {

              showToast(
                "저장된 이미지를 카카오톡에 첨부해 주세요."
              );
            }
          }

        } catch (error) {

          if (error.name !== "AbortError") {

            showToast(
              getErrorMessage(error),
              true
            );
          }

        } finally {

          button.disabled = false;
        }
      });
    });

  refreshIcons();

  window.scrollTo(0, 0);
}
/* ========================================
   입출고 내역 리스트
======================================== */

function renderHistoryList() {

  const list = $("historyList");

  if (!list) return;

  list.replaceChildren();

  if (historyLoading || historyError) {

    $("historyTotal").textContent = "—";
    $("historyInbound").textContent = "—";
    $("historyOutbound").textContent = "—";

    list.innerHTML = `
            <div class="history-empty">

                <i data-lucide="${
      historyError ? "alert-circle" : "loader-circle"
    }"></i>

                <strong>${
      historyError
        ? "내역을 불러오지 못했어요"
        : "내역을 불러오는 중이에요"
    }</strong>

                <span>${escapeHTML(historyError)}</span>

            </div>
        `;

    refreshIcons();

    return;
  }

  const summaryRecords = historyRecords.filter(record =>

    historyLocation === "ALL"
    || record.location === historyLocation
  );

  const inboundCount = summaryRecords.filter(record =>

    getHistoryType(record).direction === "IN"
  ).length;

  const outboundCount = summaryRecords.filter(record =>

    getHistoryType(record).direction === "OUT"
  ).length;

  $("historyTotal").textContent =
    `${summaryRecords.length}건`;

  $("historyInbound").textContent =
    `${inboundCount}건`;

  $("historyOutbound").textContent =
    `${outboundCount}건`;

  const records = getFilteredHistory();

  if (!records.length) {

    list.innerHTML = `

            <div class="history-empty">

                <i data-lucide="clipboard-list"></i>

                <strong>입출고 내역이 없어요</strong>

                <span>
                    선택한 조건에 해당하는 기록이 없습니다.
                </span>

            </div>

        `;

    refreshIcons();

    return;
  }

  let previousDate = "";

  records.forEach(record => {

    const date = getHistoryDate(record);

    const dateLabel = formatHistoryDate(date);

    if (previousDate !== dateLabel) {

      const heading = document.createElement("div");

      heading.className = "history-date-heading";

      heading.textContent = dateLabel;

      list.appendChild(heading);

      previousDate = dateLabel;
    }

    list.appendChild(
      createHistoryItem(record)
    );
  });

  refreshIcons();
}


/* ========================================
   개별 입출고 내역
======================================== */

function createHistoryItem(record) {

  const type = getHistoryType(record);

  const direction = type.direction;

  const sign =
    direction === "IN" ? "+"
      : direction === "OUT" ? "−"
        : "";

  const button = document.createElement("button");

  button.type = "button";

  button.className = "history-item";

  button.dataset.direction = direction;

  button.innerHTML = `

        <div class="history-item-icon">

            <i data-lucide="${type.icon}"></i>

        </div>

        <div class="history-item-body">

            <div class="history-item-header">

                <strong>${type.label}</strong>

                <div class="history-item-time">

                    ${formatHistoryTime(
    getHistoryDate(record)
  )}

                    <i data-lucide="chevron-right"></i>

                </div>

            </div>

            <div class="history-item-description">

                ${escapeHTML(
    getHistoryDescription(record)
  )}

            </div>

            <div class="history-item-products">

                ${PRODUCTS
    .filter(product =>
      (record.items?.[product.code] || 0) > 0
    )
    .map(product => {

      const quantity =
        record.items[product.code];

      return `

                            <div class="history-product-row">

                                <span>${product.name}</span>

                                <div class="history-product-value">

                                    <strong>
                                        ${sign}${formatQuantity(
        quantity,
        product.code
      )}
                                    </strong>

                                    ${BOX_SIZES[product.code] ? `

                                        <small>
                                            ${formatBoxQuantity(
        quantity,
        product.code
      )}
                                        </small>

                                    ` : ""}

                                </div>

                            </div>

                        `;
    })
    .join("")}

            </div>

        </div>

    `;

  button.addEventListener("click", () => {

    renderHistoryDetail(record);
  });

  return button;
}

/* ========================================
   입출고 상세 화면
======================================== */

function renderHistoryDetail(record) {

  const type = getHistoryType(record);

  const sign =
    type.direction === "IN" ? "+"
      : type.direction === "OUT" ? "−"
        : "";

  const installTypeLabels = {
    NEW: "신규 설치",
    ADDITIONAL: "추가 설치",
    REPLACE: "교체"
  };

  mainContent.replaceChildren();

  const back = document.createElement("button");

  back.type = "button";
  back.className = "page-back";

  back.innerHTML = `
        <i data-lucide="arrow-left"></i>
        <span>뒤로</span>
    `;

  back.addEventListener("click", () => {

    mainContent.replaceChildren();

    renderHistory();

    window.scrollTo(0, 0);
  });

  mainContent.appendChild(back);

  mainContent.appendChild(
    createHeading(
      type.label,
      getHistoryDescription(record)
    )
  );

  const detail = document.createElement("section");

  detail.className = "history-detail";

  const fields = [
    [
      "등록 일시",
      formatHistoryFullDate(
        getHistoryDate(record)
      )
    ],
    [
      "재고 장소",
      getHistoryLocationName(record.location)
    ],
    [
      "등록자",
      record.createdByName || (
        record.type === "INITIAL"
          ? "본사 관리자"
          : "—"
      )
    ],
    [
      "출고 구분",
      installTypeLabels[record.installType]
    ],
    [
      "설치처",
      record.storeName
    ],
    [
      "입고처",
      record.sourceName
    ],
    [
      "발송 장소",
      record.source
        ? getHistoryLocationName(record.source)
        : null
    ],
    [
      "수령 장소",
      record.destination
        ? getHistoryLocationName(record.destination)
        : null
    ]
  ];

  detail.innerHTML = `

        <div class="history-detail-info">

            ${fields
    .filter(([, value]) => value)
    .map(([label, value]) => `

                    <div class="history-detail-row">

                        <span>${label}</span>

                        <strong>
                            ${escapeHTML(value)}
                        </strong>

                    </div>

                `)
    .join("")}

        </div>

        <div class="history-detail-products">

            <h2>물품 내역</h2>

            ${PRODUCTS.map(product => {

    const quantity =
      record.items?.[product.code] ?? 0;

    return `

                    <div class="history-detail-product">

                        <span>${product.name}</span>

                        <div class="history-detail-quantity">

                            <strong>
                                ${quantity > 0 ? sign : ""}
                                ${formatQuantity(
      quantity,
      product.code
    )}
                            </strong>

                            ${BOX_SIZES[product.code] ? `

                                <small>
                                    ${formatBoxQuantity(
      quantity,
      product.code
    )}
                                </small>

                            ` : ""}

                        </div>

                    </div>

                `;
  }).join("")}

        </div>

        <div class="history-detail-memo">

            <h2>비고</h2>

            <p>${escapeHTML(
    record.memo || "등록된 비고가 없습니다."
  )}</p>

        </div>

        <div class="history-detail-id">

            <span>내역 번호</span>

            <small>${escapeHTML(record.id)}</small>

        </div>

    `;

  mainContent.appendChild(detail);
  if (
    isHQ() && ["INSTALL_OUT", "TRANSFER_OUT"].includes(record.type)
  ) {

    const invoiceButton = document.createElement("button");

    invoiceButton.type = "button";

    invoiceButton.className = "history-invoice-btn";

    invoiceButton.innerHTML = `

        <i data-lucide="file-text"></i>

        <span>출고 확인서 발급</span>

        <i data-lucide="chevron-right"></i>

    `;

    invoiceButton.addEventListener("click", () => {

      renderInvoiceScreen(record);
    });

    mainContent.appendChild(invoiceButton);
  }

  refreshIcons();

  window.scrollTo(0, 0);
}
/* ========================================
   기능 연결 전 안내 화면
======================================== */

function renderPlaceholder(
  title,
  description,
  iconName
) {
  mainContent.appendChild(
    createHeading(title, description)
  );

  const card = document.createElement("section");
  card.className = "card";

  const empty = document.createElement("div");
  empty.className = "empty-state";

  const icon = document.createElement("i");
  icon.dataset.lucide = iconName;

  const label = document.createElement("strong");
  label.textContent = "기능 연결 준비 중";

  const text = document.createElement("p");
  text.textContent =
    "입출고 등록 기능은 준비 중이에요.";

  empty.append(icon, label, text);
  card.appendChild(empty);

  mainContent.appendChild(card);
}

/* ========================================
   페이지 전환
======================================== */

function navigate(page) {
  if (!currentUser) return;

  const allowedPages = getMenus().map(
    (menu) => menu.id
  );

  if (!allowedPages.includes(page)) {
    showToast("접근할 수 없는 메뉴입니다.", true);
    return;
  }
  stopHistoryListener();

  currentPage = page;

  mainContent.replaceChildren();

  switch (page) {
    case "home":
      renderHome();
      break;

    case "inventory":
      renderInventory();
      break;

    case "outbound":
      renderMovementMenu("outbound");
      break;

    case "inbound":
      renderMovementMenu("inbound");
      break;

    case "history":
      resetHistoryFilters();
      renderHistory();
      break;
  }

  renderNavigation();
  refreshIcons();

  updateInventoryUI();
  updatePendingUI();

  window.scrollTo(0, 0);
}

/* ========================================
   로그인 이벤트
======================================== */

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const email = $("email").value.trim();
  const password = $("password").value;

  if (!email || !password) {
    showToast(
      "이메일과 비밀번호를 입력해 주세요.",
      true
    );

    return;
  }

  loginBtn.disabled = true;
  loginBtn.textContent = "로그인 중...";

  try {
    await login(email, password);

    $("password").value = "";

    showToast("로그인되었습니다.");

  } catch (error) {
    console.error(error);

    showToast(getErrorMessage(error), true);

  } finally {
    loginBtn.disabled = false;
    loginBtn.textContent = "로그인";
  }
});

/* ========================================
   로그아웃
======================================== */

logoutBtn.addEventListener("click", async () => {
  logoutBtn.disabled = true;

  try {
    await logout();

    showToast("로그아웃되었습니다.");

  } catch (error) {
    console.error(error);

    showToast(getErrorMessage(error), true);

  } finally {
    logoutBtn.disabled = false;
  }
});

/* ========================================
   로그인 상태 감지
======================================== */

watchAuth(
  (user) => {
    if (user) {
      showApp(user);
    } else {
      showLogin();
    }
  },

  (error) => {
    showLogin();

    showToast(getErrorMessage(error), true);
  }
);

refreshIcons();
