import ExcelJS from 'exceljs';
import {
  type Field,
  HOTEL_FIELDS,
  ROOM_COLUMNS,
  ROOM_TYPE_COLUMNS,
  SHEET,
  VERIFICATION_FIELDS,
} from './hotel-workbook';

/** The names the partner picks from, as stored in the catalog. */
export interface ImportCatalog {
  amenities: string[];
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
  const amenityExample = catalog.amenities.slice(0, 3).join(', ');
  const bed = (i: number) =>
    catalog.bedTypes[i] ?? catalog.bedTypes[0] ?? 'Giường đôi';

  guide(book.addWorksheet(SHEET.guide), catalog);

  const hotelFields = HOTEL_FIELDS.map((f) =>
    f.key === 'amenities' ? { ...f, example: amenityExample } : f,
  );
  recordSheet(book.addWorksheet(SHEET.hotel), hotelFields, example);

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
      catalog.amenities.slice(0, 2).join(', '),
    ]);
    roomTypes.addRow([
      'Family Suite',
      'Căn hộ gia đình hai phòng ngủ.',
      '4',
      '45',
      '1500000',
      `${bed(0)} x1; ${bed(1)} x2`,
      catalog.amenities.slice(0, 3).join(', '),
    ]);
    rooms.addRow(['Deluxe Double', '101-110', '1', '']);
    rooms.addRow(['Family Suite', '201-205', '2', 'Tầng gia đình']);
  }

  recordSheet(
    book.addWorksheet(SHEET.verification),
    VERIFICATION_FIELDS,
    example,
  );

  const list = book.addWorksheet(SHEET.catalog);
  list.columns = [
    { header: 'Tiện ích', width: 36 },
    { header: 'Loại giường', width: 28 },
  ];
  styleHeader(list.getRow(1));
  catalog.amenities.forEach((name, i) => (list.getCell(i + 2, 1).value = name));
  catalog.bedTypes.forEach((name, i) => (list.getCell(i + 2, 2).value = name));

  return Buffer.from(await book.xlsx.writeBuffer());
}

function guide(sheet: ExcelJS.Worksheet, catalog: ImportCatalog) {
  sheet.getColumn(1).width = 120;
  const lines = [
    'NHẬP THÔNG TIN KHÁCH SẠN TỪ EXCEL',
    '',
    '1. Điền sheet "Khách sạn": mỗi dòng một thông tin, nhập ở cột "Giá trị". Ô có dấu * là bắt buộc.',
    '2. Điền sheet "Loại phòng": mỗi dòng một loại phòng. Giường ghi "Tên giường x số lượng", nhiều loại cách nhau dấu ";".',
    '3. Điền sheet "Phòng": mỗi dòng một nhóm phòng của một loại phòng, số phòng ghi dạng "101-110, 115".',
    '4. Điền sheet "Xác minh": thông tin pháp lý, tài khoản nhận tiền và cơ sở lưu trú. Có thể để trống và bổ sung sau.',
    '5. Tải file lên ở màn hình đăng ký khách sạn. Hệ thống kiểm tra toàn bộ file và báo lỗi theo từng ô trước khi lưu.',
    '6. Giấy tờ (giấy phép kinh doanh, PCCC, ANTT, CCCD) tải lên sau, ở bước giấy tờ; khi đủ giấy tờ thì gửi duyệt.',
    '',
    `Tiện ích và loại giường phải đúng tên trong sheet "Danh mục" (${catalog.amenities.length} tiện ích, ${catalog.bedTypes.length} loại giường).`,
    'Không đổi tên sheet, không xoá cột A (ẩn) của sheet "Khách sạn" và "Xác minh".',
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
