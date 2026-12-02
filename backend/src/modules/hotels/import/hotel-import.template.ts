import ExcelJS from 'exceljs';
import {
  CATALOG,
  columnLetter,
  type Field,
  HOTEL_FIELDS,
  ROOM_COLUMNS,
  ROOM_TYPE_COLUMNS,
  SHEET,
  TICK,
  VERIFICATION_FIELDS,
} from './hotel-workbook';

/** The names the partner picks from, as stored in the catalog; amenities in the order shown. */
export interface ImportCatalog {
  amenities: { name: string; category: string }[];
  bedTypes: string[];
}

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFFE8E1' },
};
const REQUIRED = ' *';

/**
 * The onboarding workbook. Empty for the partner to fill (`GET /hotels/import/template`); with `example` the values
 * are filled with a sample hotel (the demo file in docs/demo/onboarding). Value cells are formatted as text, so phone
 * numbers, account numbers and tax codes keep their leading zeros.
 */
export async function buildHotelTemplate(
  catalog: ImportCatalog,
  { example = false } = {},
): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  book.creator = 'StayReco';
  // The room type names in the headers of "Danh mục" are formulas: have Excel work them out on opening.
  book.calcProperties.fullCalcOnLoad = true;
  const bed = (i: number) =>
    catalog.bedTypes[i] ?? catalog.bedTypes[0] ?? 'Giường đôi';

  guide(book.addWorksheet(SHEET.guide), catalog);

  recordSheet(book.addWorksheet(SHEET.hotel), HOTEL_FIELDS, example);

  const roomTypes = tableSheet(
    book.addWorksheet(SHEET.roomTypes),
    ROOM_TYPE_COLUMNS,
  );
  const rooms = tableSheet(book.addWorksheet(SHEET.rooms), ROOM_COLUMNS);
  if (example) {
    roomTypes.addRow([
      'Deluxe Double',
      'Phòng đôi hướng sông, ban công riêng.',
      '2',
      '28',
      '900000',
      `${bed(0)} x1`,
    ]);
    roomTypes.addRow([
      'Family Suite',
      'Căn hộ gia đình hai phòng ngủ.',
      '4',
      '45',
      '1500000',
      `${bed(0)} x1; ${bed(1)} x2`,
    ]);
    rooms.addRow(['Deluxe Double', '101-110', '1', '']);
    rooms.addRow(['Family Suite', '201-205', '2', 'Tầng gia đình']);
  }

  recordSheet(
    book.addWorksheet(SHEET.verification),
    VERIFICATION_FIELDS,
    example,
  );

  tickSheet(book.addWorksheet(SHEET.catalog), catalog, example);

  const beds = book.addWorksheet(SHEET.bedTypes);
  beds.columns = [{ header: 'Loại giường', width: 32 }];
  styleHeader(beds.getRow(1));
  catalog.bedTypes.forEach((name) => beds.addRow([name]));

  return Buffer.from(await book.xlsx.writeBuffer());
}

/**
 * "Danh mục": one amenity per row, ticked (drop-down ✓) for the hotel and for each room type. The room type columns
 * show the names of sheet "Loại phòng" by formula, so the partner never types them twice; a column whose room type
 * row is still empty has a blank header and is greyed out until that row is filled.
 */
function tickSheet(
  sheet: ExcelJS.Worksheet,
  catalog: ImportCatalog,
  example: boolean,
) {
  const first = CATALOG.firstRoomTypeColumn;
  const lastColumn = first + CATALOG.roomTypeColumns - 1;
  sheet.columns = [
    { header: CATALOG.nameHeader, width: 32 },
    { header: CATALOG.groupHeader, width: 16 },
    { header: CATALOG.hotelHeader, width: 12 },
    ...Array.from({ length: CATALOG.roomTypeColumns }, () => ({
      header: '',
      width: 16,
    })),
  ];
  // What the header formulas give before Excel recalculates them.
  const exampleNames = ['Deluxe Double', 'Family Suite'];
  for (let i = 0; i < CATALOG.roomTypeColumns; i++) {
    const source = `'${SHEET.roomTypes}'!A${i + 2}`;
    const cell = sheet.getCell(1, first + i);
    cell.value = {
      formula: `IF(${source}="","",${source})`,
      result: (example && exampleNames[i]) || '',
    };
    cell.note = `Tiện ích của loại phòng ở dòng ${i + 2} sheet "Loại phòng". Cột để trống cho tới khi dòng đó có tên loại phòng.`;
  }
  styleHeader(sheet.getRow(1));
  sheet.getRow(1).alignment = { wrapText: true, vertical: 'middle' };
  sheet.views = [{ state: 'frozen', xSplit: 2, ySplit: 1 }];

  // Grey while the column has no room type: the formula keeps the header empty.
  const header = `${columnLetter(first)}$1`;
  sheet.addConditionalFormatting({
    ref: `${columnLetter(first)}1:${columnLetter(lastColumn)}${catalog.amenities.length + 1}`,
    rules: [
      {
        type: 'expression',
        priority: 1,
        formulae: [`${header}=""`],
        style: {
          fill: {
            type: 'pattern',
            pattern: 'solid',
            bgColor: { argb: 'FFEDEDED' },
          },
        },
      },
    ],
  });

  catalog.amenities.forEach(({ name, category }, i) => {
    const row = sheet.addRow([name, category]);
    for (let col = CATALOG.hotelColumn; col <= lastColumn; col++) {
      const cell = row.getCell(col);
      cell.dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`"${TICK}"`],
        showErrorMessage: true,
        errorTitle: 'Chỉ đánh dấu',
        error: `Chọn ${TICK} trong danh sách, hoặc để trống`,
      };
      cell.alignment = { horizontal: 'center' };
    }
    // The sample hotel and its Family Suite have the first 3 amenities, the Deluxe Double the first 2.
    if (example && i < 3) {
      row.getCell(CATALOG.hotelColumn).value = TICK;
      row.getCell(first + 1).value = TICK;
      if (i < 2) row.getCell(first).value = TICK;
    }
  });
}

function guide(sheet: ExcelJS.Worksheet, catalog: ImportCatalog) {
  sheet.getColumn(1).width = 120;
  const lines = [
    'NHẬP THÔNG TIN KHÁCH SẠN TỪ EXCEL',
    '',
    '1. Điền sheet "Khách sạn": mỗi dòng một thông tin, nhập ở cột "Giá trị". Ô có dấu * là bắt buộc.',
    `2. Điền sheet "Loại phòng": mỗi dòng một loại phòng. Giường ghi "Tên giường x số lượng", nhiều loại cách nhau dấu ";", tên lấy ở sheet "Danh mục giường" (${catalog.bedTypes.length} loại).`,
    '3. Điền sheet "Phòng": mỗi dòng một nhóm phòng của một loại phòng, số phòng ghi dạng "101-110, 115".',
    `4. Đánh dấu tiện ích ở sheet "Danh mục" (${catalog.amenities.length} tiện ích): bấm vào ô rồi chọn ${TICK}. Cột "Khách sạn" là tiện ích chung; mỗi cột sau là một loại phòng, theo thứ tự các dòng của sheet "Loại phòng" (tên hiện ở đầu cột).`,
    '5. Điền sheet "Xác minh": thông tin pháp lý, tài khoản nhận tiền và cơ sở lưu trú. Có thể để trống và bổ sung sau.',
    '6. Tải file lên ở màn hình đăng ký khách sạn. Hệ thống kiểm tra toàn bộ file và báo lỗi theo từng ô trước khi lưu.',
    '7. Giấy tờ (giấy phép kinh doanh, PCCC, ANTT, CCCD) tải lên sau, ở bước giấy tờ, nhiều tệp một lần; khi đủ giấy tờ thì gửi duyệt.',
    '',
    'Không đổi tên sheet, không sửa tên tiện ích ở sheet "Danh mục", không xoá cột A (ẩn) của sheet "Khách sạn" và "Xác minh".',
  ];
  lines.forEach((text, i) => {
    const cell = sheet.getCell(i + 1, 1);
    cell.value = text;
    if (i === 0) cell.font = { bold: true, size: 14 };
  });
}

/** One field per row: hidden key, label, value (text), example. */
function recordSheet(
  sheet: ExcelJS.Worksheet,
  fields: Field[],
  example: boolean,
) {
  sheet.columns = [
    { header: 'Khoá', width: 30, hidden: true },
    { header: 'Thông tin', width: 46 },
    { header: 'Giá trị', width: 48, style: { numFmt: '@' } },
    { header: 'Ví dụ / ghi chú', width: 60 },
  ];
  styleHeader(sheet.getRow(1));
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  for (const f of fields) {
    const note = [f.example, f.hint]
      .filter((v) => v !== undefined && v !== '')
      .join(' — ');
    const row = sheet.addRow([
      f.key,
      f.label + (f.required ? REQUIRED : ''),
      example && f.example !== undefined ? String(f.example) : '',
      note,
    ]);
    row.getCell(3).numFmt = '@';
    row.getCell(4).font = { italic: true, color: { argb: 'FF808080' } };
    if (f.required) row.getCell(2).font = { bold: true };
  }
}

/** One item per row from row 2; every value cell is text. */
function tableSheet(sheet: ExcelJS.Worksheet, columns: Field[]) {
  sheet.columns = columns.map((c) => ({
    header: c.label + (c.required ? REQUIRED : ''),
    width: Math.max(16, c.label.length + 6),
    style: { numFmt: '@' },
  }));
  styleHeader(sheet.getRow(1));
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  // The column style (text) applies to every cell the partner types in; rows are not created ahead, so `addRow`
  // still writes the example rows from row 2.
  columns.forEach((c, i) => {
    if (c.hint) sheet.getCell(1, i + 1).note = c.hint;
  });
  return sheet;
}

function styleHeader(row: ExcelJS.Row) {
  row.font = { bold: true };
  row.eachCell((cell) => (cell.fill = HEADER_FILL));
}
