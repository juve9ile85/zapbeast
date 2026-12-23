import { formatBoxQuantity, BOX_SIZES } from "./inventory.js";

const LOCATIONS = [
  { code: "WAREHOUSE", name: "사무실창고" },
  { code: "SEOUL", name: "서울" },
  { code: "BUSAN", name: "부산" }
];

const PRODUCTS = [
  { code: "ST08", name: "8구 스테이션" },
  { code: "ST16", name: "16구 스테이션" },
  { code: "ST20", name: "20구 스테이션" },
  { code: "BAT", name: "배터리" },
  { code: "STAND", name: "스탠드" }
];

const COLORS = {
  navy: "20354D",
  header: "344D65",
  white: "FFFFFF",
  text: "263445",
  muted: "64748B",
  border: "D4DCE5",
  stripe: "F3F6FA",
  total: "E3EDF7",
  red: "B91C1C",
  redLight: "FDECEC",
  redDark: "991B1B"
};

const FONT = "맑은 고딕";


/* ========================================
   공통 유틸리티
======================================== */

function getDate() {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul"
  }).format(new Date());
}

function getDateTime() {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).format(new Date());
}

function validateStock(cache) {
  for (const location of LOCATIONS) {
    const stock = cache?.[location.code];

    if (!stock) {
      throw new Error("전체 재고를 불러오는 중입니다.");
    }

    for (const product of PRODUCTS) {
      for (const target of [stock, stock.defective]) {
        const quantity = target?.[product.code];

        if (!Number.isSafeInteger(quantity) || quantity < 0) {
          throw new Error(
            `${location.name} ${product.name} 재고를 확인해 주세요.`
          );
        }
      }
    }
  }
}

function getRows(cache, defective = false) {
  return PRODUCTS.map(product => {
    const quantities = LOCATIONS.map(location => {
      const stock = cache[location.code];

      return defective
        ? stock.defective[product.code]
        : stock[product.code];
    });

    return {
      ...product,
      quantities,
      total: quantities.reduce((sum, qty) => sum + qty, 0)
    };
  });
}


/* ========================================
   엑셀 스타일 유틸리티
======================================== */

function excelFill(color) {
  return {
    type: "pattern",
    pattern: "solid",
    fgColor: {
      argb: "FF" + color
    }
  };
}

function excelBorder() {
  const border = {
    style: "thin",
    color: {
      argb: "FF" + COLORS.border
    }
  };

  return {
    top: border,
    bottom: border,
    left: border,
    right: border
  };
}

function styleCell(cell, options = {}) {
  cell.font = {
    name: FONT,
    size: options.size ?? 11,
    bold: options.bold ?? false,
    color: {
      argb: "FF" + (options.color || COLORS.text)
    }
  };

  cell.alignment = {
    vertical: "middle",
    horizontal: options.align || "center",
    wrapText: true,
    indent: options.indent || 0
  };

  if (options.background) {
    cell.fill = excelFill(options.background);
  }

  if (options.border) {
    cell.border = excelBorder();
  }

  if (options.numFmt) {
    cell.numFmt = options.numFmt;
  }
}

function createExcelHeader(sheet, rowNumber, values) {
  const row = sheet.getRow(rowNumber);

  row.values = values;
  row.height = 30;

  values.forEach((value, index) => {
    styleCell(row.getCell(index + 1), {
      size: 11,
      bold: true,
      color: COLORS.white,
      background: COLORS.header,
      border: true
    });
  });
}

function createMergedCell(sheet, range, value, options) {
  sheet.mergeCells(range);

  const address = range.split(":")[0];
  const cell = sheet.getCell(address);

  cell.value = value;

  styleCell(cell, options);

  return cell;
}


/* ========================================
   엑셀 워크시트 생성
======================================== */

function createExcelSheet(
  workbook,
  cache,
  defective,
  reportDateTime
) {
  const rows = getRows(cache, defective);

  const sheet = workbook.addWorksheet(
    defective ? "불량재고" : "정상재고",
    {
      properties: {
        tabColor: {
          argb: defective
            ? "FFB91C1C"
            : "FF20354D"
        },
        defaultRowHeight: 24
      },

      views: [
        {
          state: "frozen",
          xSplit: 1,
          ySplit: 6,
          showGridLines: false,
          zoomScale: 100
        }
      ],

      pageSetup: {
        paperSize: 9,
        orientation: "landscape",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 1,

        margins: {
          left: 0.3,
          right: 0.3,
          top: 0.4,
          bottom: 0.4,
          header: 0.2,
          footer: 0.2
        },

        horizontalCentered: true
      }
    }
  );

  sheet.columns = [
    { width: 27 },
    { width: 20 },
    { width: 20 },
    { width: 20 },
    { width: 20 },
    { width: 12 }
  ];

  sheet.pageSetup.printArea = "A1:F21";


  /* ========================================
     01. 상단 타이틀
  ======================================== */

  createMergedCell(
    sheet,
    "A1:F1",
    "STATION MANAGEMENT",
    {
      size: 10,
      bold: true,
      color: "CBD5E1",
      background: COLORS.navy,
      align: "left",
      indent: 1
    }
  );

  sheet.getRow(1).height = 26;

  createMergedCell(
    sheet,
    "A2:F2",
    defective
      ? "전체 불량 재고 현황표"
      : "전체 정상 재고 현황표",
    {
      size: 23,
      bold: true,
      color: COLORS.white,
      background: COLORS.navy,
      align: "left",
      indent: 1
    }
  );

  sheet.getRow(2).height = 48;


  /* ========================================
     02. 기준일 및 발급 정보
  ======================================== */

  createMergedCell(
    sheet,
    "A3:C3",
    `기준일 : ${reportDateTime}`,
    {
      size: 10,
      color: COLORS.muted,
      align: "left",
      indent: 1
    }
  );

  createMergedCell(
    sheet,
    "D3:F3",
    "발급 : 본사 관리팀",
    {
      size: 10,
      color: COLORS.muted,
      align: "right",
      indent: 1
    }
  );

  sheet.getRow(3).height = 28;
  sheet.getRow(4).height = 12;


  /* ========================================
     03. 재고 현황 제목
  ======================================== */

  createMergedCell(
    sheet,
    "A5:F5",
    defective
      ? "01   불량 재고 현황"
      : "01   정상 재고 현황",
    {
      size: 13,
      bold: true,
      color: defective
        ? COLORS.redDark
        : COLORS.navy,
      align: "left"
    }
  );

  sheet.getRow(5).height = 30;


  /* ========================================
     04. 재고 테이블 헤더
  ======================================== */

  createExcelHeader(sheet, 6, [
    "품목",
    "사무실창고",
    "서울",
    "부산",
    "합계",
    "단위"
  ]);


  /* ========================================
     05. 재고 데이터
  ======================================== */

  rows.forEach((item, index) => {
    const rowNumber = 7 + index;
    const row = sheet.getRow(rowNumber);

    row.values = [
      item.name,
      ...item.quantities,
      {
        formula: `SUM(B${rowNumber}:D${rowNumber})`,
        result: item.total
      },
      "EA"
    ];

    row.height = 32;

    for (let col = 1; col <= 6; col++) {
      const cell = row.getCell(col);

      let background = index % 2 === 0
        ? COLORS.white
        : COLORS.stripe;

      let color = COLORS.text;

      if (col === 5) {
        background = defective
          ? COLORS.redLight
          : COLORS.total;
      }

      if (defective && col >= 2 && col <= 5) {
        const quantity = col === 5
          ? item.total
          : item.quantities[col - 2];

        if (quantity > 0) {
          color = COLORS.red;
        }
      }

      styleCell(cell, {
        size: col >= 2 && col <= 5 ? 13 : 11,
        bold: col === 1 || col === 5,
        color,
        background,
        border: true,

        align: col === 1
          ? "left"
          : col === 6
            ? "center"
            : "right",

        indent: col === 6 ? 0 : 1,

        numFmt: col >= 2 && col <= 5
          ? "#,##0"
          : undefined
      });
    }
  });

  sheet.getRow(12).height = 15;


  /* ========================================
     06. BOX 환산 현황
  ======================================== */

  createMergedCell(
    sheet,
    "A13:F13",
    "02   BOX 단위 환산 현황",
    {
      size: 13,
      bold: true,
      color: COLORS.navy,
      align: "left"
    }
  );

  sheet.getRow(13).height = 30;

  createExcelHeader(sheet, 14, [
    "품목",
    "사무실창고",
    "서울",
    "부산",
    "합계",
    "포장단위"
  ]);

  const boxRows = rows.filter(
    item => BOX_SIZES[item.code]
  );

  boxRows.forEach((item, index) => {
    const rowNumber = 15 + index;
    const row = sheet.getRow(rowNumber);

    const sourceRow = 7 + rows.findIndex(
      product => product.code === item.code
    );

    const boxSize = BOX_SIZES[item.code];

    const boxCells = ["B", "C", "D", "E"].map(
      (column, colIndex) => {
        const ref = `${column}${sourceRow}`;

        const quantity = colIndex === 3
          ? item.total
          : item.quantities[colIndex];

        return {
          formula:
            `INT(${ref}/${boxSize})&" BOX"&` +
            `IF(MOD(${ref},${boxSize})=0,"",` +
            `" + "&MOD(${ref},${boxSize})&" EA")`,

          result:
            `${Math.floor(quantity / boxSize)} BOX` +
            (
              quantity % boxSize
                ? ` + ${quantity % boxSize} EA`
                : ""
            )
        };
      }
    );

    row.values = [
      item.name,
      ...boxCells,
      `${boxSize} EA`
    ];

    row.height = 34;

    for (let col = 1; col <= 6; col++) {
      styleCell(row.getCell(col), {
        size: 11,
        bold: col === 1 || col === 5,

        background: col === 5
          ? defective
            ? COLORS.redLight
            : COLORS.total
          : index % 2 === 0
            ? COLORS.white
            : COLORS.stripe,

        border: true,
        align: col === 1 ? "left" : "center",
        indent: col === 1 ? 1 : 0
      });
    }
  });


  /* ========================================
     07. 하단 안내
  ======================================== */

  sheet.getRow(17).height = 12;

  createMergedCell(
    sheet,
    "A18:F18",
    "※ 배터리 1 BOX = 42 EA / 스탠드 1 BOX = 5 EA",
    {
      size: 10,
      color: COLORS.muted,
      align: "left"
    }
  );

  createMergedCell(
    sheet,
    "A19:F19",
    defective
      ? "※ 불량 재고는 정상 재고와 별도로 관리됩니다."
      : "※ 불량품 및 수령 대기 물품은 정상 보유 재고에서 제외됩니다.",
    {
      size: 10,
      color: COLORS.muted,
      align: "left"
    }
  );

  sheet.getRow(18).height = 23;
  sheet.getRow(19).height = 23;
  sheet.getRow(20).height = 10;


  /* ========================================
     08. 하단 브랜드
  ======================================== */

  createMergedCell(
    sheet,
    "A21:F21",
    "STATION MANAGEMENT  |  INTERNAL DOCUMENT",
    {
      size: 10,
      bold: true,
      color: COLORS.white,
      background: COLORS.navy
    }
  );

  sheet.getRow(21).height = 28;

  sheet.headerFooter.oddFooter =
    "&LSTATION MANAGEMENT&C재고 현황표&RPage &P / &N";

  return sheet;
}


/* ========================================
   엑셀 다운로드
======================================== */

export async function downloadStockExcel(cache) {
  validateStock(cache);

  if (!window.ExcelJS) {
    throw new Error(
      "엑셀 라이브러리를 불러오지 못했습니다."
    );
  }

  const snapshot = JSON.parse(JSON.stringify(cache));

  const reportDate = getDate();
  const reportDateTime = getDateTime();

  const workbook = new window.ExcelJS.Workbook();

  workbook.creator = "STATION MANAGEMENT";
  workbook.company = "본사 관리팀";
  workbook.title = "전체 재고 현황표";
  workbook.subject = "정상 및 불량 재고 현황";
  workbook.created = new Date();
  workbook.modified = new Date();

  workbook.calcProperties.fullCalcOnLoad = true;

  createExcelSheet(
    workbook,
    snapshot,
    false,
    reportDateTime
  );

  createExcelSheet(
    workbook,
    snapshot,
    true,
    reportDateTime
  );

  const buffer = await workbook.xlsx.writeBuffer();

  const file = new File(
    [buffer],
    `전체재고현황_${reportDate}.xlsx`,
    {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    }
  );

  downloadFile(file);
}


/* ========================================
   재고 확인서 생성
======================================== */

export function createStockReport(cache) {
  validateStock(cache);

  const report = document.createElement("article");

  report.className = "stock-report";

  const reportDate = getDate();
  const reportDateTime = getDateTime();

  report.dataset.reportDate = reportDate;

  function formatCell(quantity, code) {
    return `
      <strong>
        ${quantity.toLocaleString("ko-KR")}
      </strong>

      <small>EA</small>

      ${BOX_SIZES[code] ? `
        <span class="report-box-detail">
          ${formatBoxQuantity(quantity, code)}
        </span>
      ` : ""}
    `;
  }

  function createTable(defective) {
    return `
      <section class="report-section">

        <h2>
          ${defective
      ? "02. 불량 재고"
      : "01. 정상 재고"}
        </h2>

        <table>
          <thead>
            <tr>
              <th>품목</th>
              <th>사무실창고</th>
              <th>서울</th>
              <th>부산</th>
              <th>합계</th>
            </tr>
          </thead>

          <tbody>

            ${getRows(cache, defective).map(row => `
              <tr>

                <td>${row.name}</td>

                ${row.quantities.map(qty => `
                  <td>
                    ${formatCell(qty, row.code)}
                  </td>
                `).join("")}

                <td class="report-total">
                  ${formatCell(row.total, row.code)}
                </td>

              </tr>
            `).join("")}

          </tbody>
        </table>

      </section>
    `;
  }

  report.innerHTML = `
    <header class="report-header">

      <img src="./img/main_logo.svg" alt="">

      <div>
        <span>INVENTORY STATEMENT</span>
        <h1>전체 재고 현황 확인서</h1>
      </div>

    </header>

    <div class="report-meta">
      <span>기준일 ${reportDateTime}</span>
      <span>발급 · 본사 관리팀</span>
    </div>

    ${createTable(false)}

    ${createTable(true)}

    <footer class="report-footer">

      <p>
        배터리 1 BOX = 42 EA ·
        스탠드 1 BOX = 5 EA
      </p>

      <p>
        불량 재고 및 수령 대기 물품은
        정상 보유 재고에 포함되지 않습니다.
      </p>

      <strong>STATION MANAGEMENT</strong>

    </footer>
  `;

  return report;
}


/* ========================================
   확인서 이미지 캡처
======================================== */

async function captureReport(report) {
  if (!window.html2canvas) {
    throw new Error(
      "이미지 생성 라이브러리를 불러오지 못했습니다."
    );
  }

  if (!report?.isConnected) {
    throw new Error(
      "재고 확인서 화면을 먼저 열어 주세요."
    );
  }

  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const images = [...report.querySelectorAll("img")];

  await Promise.all(
    images.map(img => {
      if (typeof img.decode === "function") {
        return img.decode().catch(() => {});
      }

      return Promise.resolve();
    })
  );

  return window.html2canvas(report, {
    scale: 3,
    backgroundColor: "#ffffff",
    windowWidth: 1000,
    useCORS: true,
    logging: false,

    onclone: clonedDocument => {
      const element = clonedDocument.querySelector(
        ".stock-report"
      );

      if (element) {
        element.style.width = "900px";
        element.style.maxWidth = "none";
        element.style.margin = "0";
        element.style.transform = "none";
      }

      const preview = clonedDocument.querySelector(
        ".stock-report-preview"
      );

      if (preview) {
        preview.style.overflow = "visible";
        preview.style.width = "auto";
        preview.style.maxWidth = "none";
      }
    }
  });
}


/* ========================================
   공유용 이미지 파일 생성
======================================== */

export async function createReportFile(report) {
  const canvas = await captureReport(report);

  const blob = await new Promise(resolve => {
    canvas.toBlob(resolve, "image/png");
  });

  if (!blob) {
    throw new Error(
      "이미지를 생성하지 못했습니다."
    );
  }

  const reportDate =
    report.dataset.reportDate || getDate();

  return new File(
    [blob],
    `전체재고현황_${reportDate}.png`,
    {
      type: "image/png"
    }
  );
}


/* ========================================
   공통 파일 다운로드
======================================== */

export function downloadFile(file) {
  if (!(file instanceof Blob)) {
    throw new Error(
      "다운로드할 파일이 올바르지 않습니다."
    );
  }

  const url = URL.createObjectURL(file);
  const link = document.createElement("a");

  link.href = url;
  link.download = file.name || "download";

  document.body.appendChild(link);

  link.click();
  link.remove();

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 30000);
}


/* ========================================
   PNG 다운로드
======================================== */

export async function downloadStockPNG(report) {
  const file = await createReportFile(report);

  downloadFile(file);
}


/* ========================================
   PDF 다운로드
======================================== */

export async function downloadStockPDF(report) {
  if (!window.jspdf?.jsPDF) {
    throw new Error(
      "PDF 라이브러리를 불러오지 못했습니다."
    );
  }

  const canvas = await captureReport(report);

  const { jsPDF } = window.jspdf;

  const pdf = new jsPDF({
    orientation: "landscape",
    unit: "mm",
    format: "a4",
    compress: true
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();

  const margin = 10;

  const ratio = Math.min(
    (pageWidth - margin * 2) / canvas.width,
    (pageHeight - margin * 2) / canvas.height
  );

  const width = canvas.width * ratio;
  const height = canvas.height * ratio;

  pdf.setProperties({
    title: "전체 재고 현황 확인서",
    subject: "정상 및 불량 재고 현황",
    author: "STATION MANAGEMENT",
    creator: "STATION MANAGEMENT"
  });

  pdf.addImage(
    canvas.toDataURL("image/png"),
    "PNG",
    (pageWidth - width) / 2,
    (pageHeight - height) / 2,
    width,
    height,
    undefined,
    "FAST"
  );

  const reportDate =
    report.dataset.reportDate || getDate();

  pdf.save(
    `전체재고현황_${reportDate}.pdf`
  );
}
