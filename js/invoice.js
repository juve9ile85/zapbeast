import {
  formatQuantity,
  formatBoxQuantity,
  BOX_SIZES
} from "./inventory.js";


const PRODUCTS = [
  { code: "ST08", name: "8구 스테이션" },
  { code: "ST16", name: "16구 스테이션" },
  { code: "ST20", name: "20구 스테이션" },
  { code: "BAT", name: "배터리" },
  { code: "STAND", name: "스탠드" }
];


const LOCATIONS = {
  WAREHOUSE: "사무실창고",
  SEOUL: "서울",
  BUSAN: "부산"
};


const INSTALL_TYPES = {
  NEW: "신규 설치",
  ADDITIONAL: "추가 설치",
  REPLACE: "교체"
};


/* ========================================
   공통 함수
======================================== */

function escapeHTML(value) {

  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}


function formatDate(value) {

  const date = value?.toDate
    ? value.toDate()
    : value;

  if (
    !(date instanceof Date)
    || Number.isNaN(date.getTime())
  ) {
    return "—";
  }

  return date.toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    hour12: false
  });
}


/* ========================================
   출고 유형별 정보
======================================== */

function getInvoiceInfo(record) {

  const locationName =
    LOCATIONS[record.location]
    || record.location
    || "—";

  switch (record.type) {

    case "TRANSFER_OUT":

      return {
        locationName,
        destinationLabel: "수령 지점",
        destinationName:
          LOCATIONS[record.destination]
          || record.destination
          || "—",
        outboundType: "지점 출고"
      };

    case "RETURN_OUT":

      return {
        locationName,
        destinationLabel: "반납 장소",
        destinationName:
          LOCATIONS[record.destination]
          || record.destination
          || "사무실창고",
        outboundType: "본사 반납"
      };

    default:

      return {
        locationName,
        destinationLabel: "설치처",
        destinationName:
          record.storeName || "—",
        outboundType:
          INSTALL_TYPES[record.installType]
          || "설치처 출고"
      };
  }
}


/* ========================================
   재고 스냅샷 검증
======================================== */

function hasStockSnapshot(record) {

  return PRODUCTS.every(({ code }) => {

    const before = record.stockBefore?.[code];
    const after = record.stockAfter?.[code];
    const quantity = record.items?.[code];

    return Number.isSafeInteger(before)
      && Number.isSafeInteger(after)
      && Number.isSafeInteger(quantity)
      && before >= 0
      && after >= 0
      && quantity >= 0
      && before - quantity === after;
  });
}


/* ========================================
   파일명 생성
======================================== */

function createFilename(record) {

  const info = getInvoiceInfo(record);

  const location = info.locationName
    .replace(/[\\/:*?"<>|]/g, "_");

  const destination = String(
    info.destinationName || "출고처"
  )
    .replace(/[\\/:*?"<>|]/g, "_")
    .slice(0, 60);

  const date = record.createdAt?.toDate
    ? record.createdAt.toDate()
    : record.createdAt;

  const ymd = date instanceof Date
  && !Number.isNaN(date.getTime())
    ? new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(date).replaceAll("-", "")
    : "날짜미상";

  return `${location}_${destination}_출고확인서_${ymd}`;
}


/* ========================================
   출고 확인서 생성
======================================== */

export function createInvoice(record) {

  const hasSnapshot = hasStockSnapshot(record);

  const info = getInvoiceInfo(record);

  const isTransfer = record.type === "TRANSFER_OUT";

  const isReturn = record.type === "RETURN_OUT";

  const invoice = document.createElement("article");

  invoice.className = "stock-invoice";

  invoice.innerHTML = `

        <header class="invoice-header">

            <strong class="invoice-brand">
                출고확인서
            </strong>

            <span>
                INVENTORY MANAGEMENT
            </span>

        </header>

        <div class="invoice-heading">

            <span>STOCK STATEMENT</span>

            <h1>물품 출고 및 재고 확인서</h1>

            <small>
                NO. ${escapeHTML(record.id)}
            </small>

        </div>

        <div class="invoice-info">

            ${[
    [
      "출고 장소",
      info.locationName
    ],
    [
      info.destinationLabel,
      info.destinationName
    ],
    [
      "출고 일시",
      formatDate(record.createdAt)
    ],
    [
      "등록자",
      record.createdByName
    ],
    [
      "출고 구분",
      info.outboundType
    ]
  ].map(([label, value]) => `

                <div class="invoice-info-row">

                    <span>
                        ${escapeHTML(label)}
                    </span>

                    <strong>
                        ${escapeHTML(value || "—")}
                    </strong>

                </div>

            `).join("")}

        </div>

        <section class="invoice-section">

            <h2>01. 물품 출고 내역</h2>

            <table class="invoice-table">

                <thead>

                    <tr>
                        <th>품목</th>
                        <th>출고 수량</th>
                    </tr>

                </thead>

                <tbody>

                    ${PRODUCTS.filter(product =>

    record.items?.[product.code] > 0

  ).map(product => {

    const quantity =
      record.items[product.code];

    return `

                            <tr>

                                <td>
                                    ${product.name}
                                </td>

                                <td>

                                    <strong>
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

                                </td>

                            </tr>

                        `;

  }).join("")}

                </tbody>

            </table>

        </section>

        <section class="invoice-section">

            <h2>02. 최종 재고현황</h2>

            ${hasSnapshot ? `

                <p class="invoice-unit">
                    ${escapeHTML(info.locationName)} 기준 · 단위 : EA
                </p>

                <table class="invoice-table invoice-stock-table">

                    <thead>

                        <tr>
                            <th>품목</th>
                            <th>기존</th>
                            <th>출고</th>
                            <th>잔여</th>
                        </tr>

                    </thead>

                    <tbody>

                        ${PRODUCTS.map(product => {

    const code = product.code;

    const before =
      record.stockBefore[code];

    const outgoing =
      record.items[code];

    const after =
      record.stockAfter[code];

    return `

                                <tr>

                                    <td>
                                        ${product.name}
                                    </td>

                                    <td>
                                        ${before.toLocaleString()}
                                    </td>

                                    <td class="${
      outgoing > 0
        ? "invoice-minus"
        : ""
    }">

                                        ${outgoing > 0
      ? "−" + outgoing.toLocaleString()
      : "—"
    }

                                    </td>

                                    <td class="invoice-remaining">

                                        ${after.toLocaleString()}

                                    </td>

                                </tr>

                            `;

  }).join("")}

                    </tbody>

                </table>

                <div class="invoice-box-summary">

                    <span>BOX 환산 잔여 재고</span>

                    ${PRODUCTS.filter(product =>

    BOX_SIZES[product.code]

  ).map(product => `

                        <div>

                            <span>
                                ${product.name}
                            </span>

                            <strong>

                                ${formatBoxQuantity(
    record.stockAfter[product.code],
    product.code
  )}

                            </strong>

                        </div>

                    `).join("")}

                </div>

            ` : `

                <div class="invoice-warning">

                    해당 출고 내역에는 당시 재고 정보가
                    저장되어 있지 않습니다.

                </div>

            `}

        </section>

        ${record.memo ? `

            <section class="invoice-section">

                <h2>03. 비고</h2>

                <p class="invoice-memo">
                    ${escapeHTML(record.memo)}
                </p>

            </section>

        ` : ""}

        <footer class="invoice-footer">

            <p>

                본 확인서는 출고 등록 시점의 전산 재고를
                기준으로 작성되었습니다.

                ${isTransfer || isReturn ? `
                    본 확인서는 발송 내역을 증명하며,
                    수령 장소의 입고 완료를 의미하지 않습니다.
                    입고 재고는 수령 확인 후 반영됩니다.
                ` : `
                    실재고와 상이한 경우 본사 관리자에게
                    알려주시기 바랍니다.
                `}

            </p>

            <div>

                <strong>
                    STATION INVENTORY SYSTEM
                </strong>

                <span>
                    ${escapeHTML(info.locationName)}
                </span>

            </div>

        </footer>

    `;

  return invoice;
}


/* ========================================
   이미지 렌더링
======================================== */

async function captureInvoice(element) {

  if (!window.html2canvas) {

    throw new Error(
      "이미지 생성 모듈을 불러오지 못했습니다."
    );
  }

  if (document.fonts?.ready) {

    await document.fonts.ready;
  }

  return window.html2canvas(element, {

    scale: 3,

    backgroundColor: "#ffffff",

    useCORS: true,

    logging: false,

    windowWidth: 760,

    onclone: clonedDocument => {

      const invoice = clonedDocument.querySelector(
        ".stock-invoice"
      );

      if (invoice) {

        invoice.style.width = "680px";
        invoice.style.maxWidth = "none";
        invoice.style.margin = "0";
        invoice.style.boxShadow = "none";
      }
    }
  });
}


/* ========================================
   이미지 Blob 생성
======================================== */

async function createInvoiceBlob(element) {

  const canvas = await captureInvoice(element);

  return new Promise((resolve, reject) => {

    canvas.toBlob(blob => {

      if (!blob) {

        reject(
          new Error("이미지를 생성하지 못했습니다.")
        );

        return;
      }

      resolve(blob);

    }, "image/png");
  });
}


/* ========================================
   파일 다운로드
======================================== */

function downloadBlob(blob, filename) {

  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");

  link.href = url;
  link.download = filename;

  document.body.appendChild(link);

  link.click();
  link.remove();

  setTimeout(() => {

    URL.revokeObjectURL(url);

  }, 10000);
}


/* ========================================
   PNG 저장
======================================== */

export async function downloadInvoicePNG(element, record) {

  const blob = await createInvoiceBlob(element);

  downloadBlob(
    blob,
    `${createFilename(record)}.png`
  );
}


/* ========================================
   PDF 저장
======================================== */

export async function downloadInvoicePDF(element, record) {

  const jsPDF = window.jspdf?.jsPDF;

  if (!jsPDF) {

    throw new Error(
      "PDF 생성 모듈을 불러오지 못했습니다."
    );
  }

  const canvas = await captureInvoice(element);

  const image = canvas.toDataURL("image/png");

  const pdf = new jsPDF({

    orientation: "portrait",

    unit: "mm",

    format: "a4"
  });

  const ratio = Math.min(

    190 / canvas.width,

    277 / canvas.height
  );

  const width = canvas.width * ratio;

  const height = canvas.height * ratio;

  pdf.addImage(

    image,

    "PNG",

    (210 - width) / 2,

    10,

    width,

    height
  );

  pdf.save(
    `${createFilename(record)}.pdf`
  );
}


/* ========================================
   공유용 이미지 준비
======================================== */

export async function prepareInvoiceShare(element, record) {

  const blob = await createInvoiceBlob(element);

  return new File(

    [blob],

    `${createFilename(record)}.png`,

    {
      type: "image/png"
    }
  );
}


/* ========================================
   모바일 공유 / PC 저장
======================================== */

export async function shareInvoice(file) {

  if (
    navigator.share
    && navigator.canShare?.({
      files: [file]
    })
  ) {

    await navigator.share({
      files: [file]
    });

    return "SHARED";
  }

  downloadBlob(file, file.name);

  return "DOWNLOADED";
}
