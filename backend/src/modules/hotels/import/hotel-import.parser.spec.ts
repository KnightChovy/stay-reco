import ExcelJS from 'exceljs';
import {
  nameKey,
  parseHotelWorkbook,
  type CatalogIds,
} from './hotel-import.parser';
import { buildHotelTemplate } from './hotel-import.template';
import { CATALOG, SHEET } from './hotel-workbook';

const AMENITIES = ['Wi-Fi miễn phí', 'Hồ bơi', 'Bãi đỗ xe'];
const BEDS = ['Giường đôi', 'Giường đơn'];
const catalog: CatalogIds = {
  amenities: new Map(AMENITIES.map((n, i) => [nameKey(n), uuid(1, i)])),
  bedTypes: new Map(BEDS.map((n, i) => [nameKey(n), uuid(2, i)])),
};
/** A valid UUID per catalog and index. */
function uuid(kind: number, i: number) {
  return `0000000${kind}-0000-4000-8000-${String(i).padStart(12, '0')}`;
}
const names = {
  amenities: AMENITIES.map((name) => ({ name, category: 'Chung' })),
  bedTypes: BEDS,
};

/** The example workbook, changed by `edit` before it is read. */
async function workbook(
  edit?: (book: ExcelJS.Workbook) => void,
  example = true,
): Promise<Buffer> {
  const file = await buildHotelTemplate(names, { example });
  if (!edit) return file;
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(file as unknown as ExcelJS.Buffer);
  edit(book);
  return Buffer.from(await book.xlsx.writeBuffer());
}

/** The row of a field on a record sheet (key in the hidden column A). */
function rowOf(
  book: ExcelJS.Workbook,
  sheet: string,
  key: string,
): ExcelJS.Row {
  const ws = book.getWorksheet(sheet)!;
  for (let n = 2; n <= ws.rowCount; n++) {
    if (ws.getRow(n).getCell(1).value === key) return ws.getRow(n);
  }
  throw new Error(`No row ${key} on ${sheet}`);
}
const setField = (
  book: ExcelJS.Workbook,
  sheet: string,
  key: string,
  value: ExcelJS.CellValue,
) => (rowOf(book, sheet, key).getCell(3).value = value);

describe('parseHotelWorkbook', () => {
  it('reads the example workbook in full', async () => {
    const { parsed, errors, warnings } = await parseHotelWorkbook(
      await workbook(),
      catalog,
    );

    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    expect(parsed).not.toBeNull();
    expect(parsed!.hotel).toMatchObject({
      name: 'StayReco Demo Riverside',
      city: 'Đà Nẵng',
      latitude: 16.0678,
      starRating: 3,
      checkInTime: '14:00',
    });
    expect(parsed!.roomConfig).toEqual({ totalRooms: 20, basePrice: 800000 });
    expect(parsed!.amenityIds).toEqual([uuid(1, 0), uuid(1, 1), uuid(1, 2)]);
    expect(parsed!.roomTypes.map((t) => t.amenityIds)).toEqual([
      [uuid(1, 0), uuid(1, 1)],
      [uuid(1, 0), uuid(1, 1), uuid(1, 2)],
    ]);
    expect(parsed!.cancellation).toEqual({
      freeCancellationDays: 1,
      feePercent: 100,
    });
    expect(parsed!.lateCheckout).toEqual({
      graceMinutes: 30,
      cutoffTime: '18:00',
      beforeCutoffPercent: 50,
      afterCutoffPercent: 100,
    });
    expect(parsed!.policies).toMatchObject({ pets: 'Không nhận thú cưng.' });
    expect(parsed!.roomTypes.map((t) => [t.name, t.beds])).toEqual([
      ['Deluxe Double', [{ bedTypeId: uuid(2, 0), quantity: 1 }]],
      [
        'Family Suite',
        [
          { bedTypeId: uuid(2, 0), quantity: 1 },
          { bedTypeId: uuid(2, 1), quantity: 2 },
        ],
      ],
    ]);
    expect(
      parsed!.rooms.map((r) => [r.roomTypeName, r.numbers.length, r.floor]),
    ).toEqual([
      ['Deluxe Double', 10, 1],
      ['Family Suite', 5, 2],
    ]);
    expect(parsed!.draft.legal.taxCode).toBe('0401234567');
    expect(parsed!.draft.beneficiary.accountNumber).toBe('0041000123456');
    expect(parsed!.draftMissing).toEqual([]);
  });

  it('lists every required cell of an empty workbook, and the missing verification fields as warnings', async () => {
    const { parsed, errors, warnings } = await parseHotelWorkbook(
      await workbook(undefined, false),
      catalog,
    );

    expect(parsed).toBeNull();
    const fields = errors.map((e) => `${e.sheet}!${e.cell}`);
    // name, address, city, email; totalRooms and basePrice.
    expect(fields).toEqual(
      expect.arrayContaining([
        'Khách sạn!C2',
        'Khách sạn!C4',
        'Khách sạn!C5',
        'Khách sạn!C11',
        'Khách sạn!C15',
        'Khách sạn!C16',
      ]),
    );
    expect(errors.every((e) => e.message.includes('Bắt buộc nhập'))).toBe(true);
    expect(warnings.filter((w) => w.sheet === SHEET.verification)).toHaveLength(
      16,
    );
    expect(warnings.some((w) => w.sheet === SHEET.roomTypes)).toBe(true);
  });

  it('keeps a partly filled verification sheet as a draft and lists what is missing', async () => {
    const file = await workbook((book) => {
      setField(book, SHEET.verification, 'legal.taxCode', '');
      setField(
        book,
        SHEET.verification,
        'beneficiary.accountNumber',
        '0041 000.123-456',
      );
      setField(
        book,
        SHEET.verification,
        'legal.representativeIdNumber',
        'c1234567',
      );
    });
    const { parsed, warnings } = await parseHotelWorkbook(file, catalog);

    expect(parsed!.draftMissing).toEqual(['legal.taxCode']);
    expect(parsed!.draft.legal.taxCode).toBeUndefined();
    expect(parsed!.draft.beneficiary.accountNumber).toBe('0041000123456');
    expect(parsed!.draft.legal.representativeIdNumber).toBe('C1234567');
    expect(warnings).toEqual([
      {
        sheet: SHEET.verification,
        cell: 'C3',
        message: 'Mã số thuế: chưa nhập, cần bổ sung trước khi gửi duyệt',
      },
    ]);
  });

  it('reads amounts, times and numbers the way partners type them', async () => {
    const file = await workbook((book) => {
      setField(book, SHEET.hotel, 'basePrice', '1.200.000 đ');
      setField(book, SHEET.hotel, 'checkInTime', '14h00');
      // A time typed in a time-formatted cell: Excel stores it as a date on 30/12/1899.
      setField(
        book,
        SHEET.hotel,
        'checkOutTime',
        new Date(Date.UTC(1899, 11, 30, 11, 30)),
      );
      rowOf(book, SHEET.hotel, 'checkOutTime').getCell(3).numFmt = 'hh:mm';
      // And in a number-formatted cell, as the fraction of a day.
      setField(book, SHEET.hotel, 'lateCutoffTime', 0.75);
      rowOf(book, SHEET.hotel, 'lateCutoffTime').getCell(3).numFmt = '0.00';
      setField(book, SHEET.hotel, 'latitude', '16,0678');
      setField(book, SHEET.hotel, 'phone', 905123456);
      book.getWorksheet(SHEET.roomTypes)!.getCell('E2').value = '950,000';
    });
    const { parsed, errors } = await parseHotelWorkbook(file, catalog);

    expect(errors).toEqual([]);
    expect(parsed!.roomConfig.basePrice).toBe(1200000);
    expect(parsed!.hotel).toMatchObject({
      checkInTime: '14:00',
      checkOutTime: '11:30',
      latitude: 16.0678,
      phone: '905123456',
    });
    expect(parsed!.lateCheckout!.cutoffTime).toBe('18:00');
    expect(parsed!.roomTypes[0].basePrice).toBe(950000);
  });

  it('points at the cell of each problem, in Vietnamese', async () => {
    const file = await workbook((book) => {
      setField(book, SHEET.hotel, 'email', 'not-an-email');
      book.getWorksheet(SHEET.catalog)!.getCell('C2').value = 'maybe';
      book.getWorksheet(SHEET.catalog)!.getCell('A3').value = 'Sân golf';
      setField(book, SHEET.hotel, 'starRating', '3.5');
      setField(book, SHEET.hotel, 'cancellationFeePercent', '');
      setField(book, SHEET.hotel, 'lateCutoffTime', '');
      setField(book, SHEET.verification, 'legal.taxCode', '12345');
      book.getWorksheet(SHEET.roomTypes)!.getCell('F3').value =
        'Giường tròn x1';
      book.getWorksheet(SHEET.rooms)!.addRow(['Penthouse', '901', '9', '']);
      book.getWorksheet(SHEET.rooms)!.addRow(['Deluxe Double', '105', '1', '']);
    });
    const { parsed, errors } = await parseHotelWorkbook(file, catalog);

    expect(parsed).toBeNull();
    const at = Object.fromEntries(
      errors.map((e) => [`${e.sheet}!${e.cell}`, e.message]),
    );
    expect(at).toMatchObject({
      'Khách sạn!C11': 'Email khách sạn: Email không hợp lệ',
      'Danh mục!C2': 'Chỉ đánh dấu ✓ hoặc để trống',
      'Danh mục!A3':
        'Tiện ích "Sân golf" không có trong hệ thống: không sửa tên ở cột này, hãy dùng file mẫu mới',
      'Khách sạn!C9': 'Hạng sao (1–5): Phải là số nguyên',
      'Khách sạn!C18':
        'Phí huỷ sau hạn (%): cần nhập khi có số ngày huỷ miễn phí',
      'Khách sạn!C20': 'Trả phòng muộn: mốc giờ (HH:mm): Bắt buộc nhập',
      'Xác minh!C3':
        'Mã số thuế: Mã số thuế gồm 10 số, hoặc 13 số dạng 0123456789-001',
      'Loại phòng!F3':
        'Loại giường không có trong Danh mục giường: Giường tròn',
      'Phòng!A4': 'Không có loại phòng "Penthouse" ở sheet Loại phòng',
      'Phòng!B5': 'Số phòng đã có ở dòng khác: 105',
    });
  });

  it('reports one Vietnamese problem per cell for unreadable numbers and room numbers', async () => {
    const file = await workbook((book) => {
      setField(book, SHEET.hotel, 'totalRooms', 'hai mươi');
      setField(book, SHEET.hotel, 'basePrice', 'abc');
      book.getWorksheet(SHEET.rooms)!.addRow(['Deluxe Double', ' ', '1', '']);
      book.getWorksheet(SHEET.rooms)!.addRow(['Deluxe Double', '120-110', '1']);
      book
        .getWorksheet(SHEET.rooms)!
        .addRow(['Deluxe Double', '130, 130', '1']);
    });
    const { errors } = await parseHotelWorkbook(file, catalog);
    const of = (cell: string) =>
      errors
        .filter((e) => `${e.sheet}!${e.cell}` === cell)
        .map((e) => e.message);

    // The schema no longer adds "Bắt buộc nhập" to a number that could not be read.
    expect(of('Khách sạn!C15')).toEqual([expect.stringMatching(/Phải là số$/)]);
    expect(of('Khách sạn!C16')).toHaveLength(1);
    expect(of('Phòng!B4')).toEqual(['Số phòng: Bắt buộc nhập']);
    expect(of('Phòng!B5')).toEqual([
      'Số phòng: "120-110": khoảng số phòng phải tăng dần',
    ]);
    expect(of('Phòng!B6')).toEqual(['Số phòng: Ghi trùng: 130']);
  });

  it('reads the ticks of the catalog sheet, however they were typed', async () => {
    const file = await workbook((book) => {
      const ws = book.getWorksheet(SHEET.catalog)!;
      // Hotel: only the pool, ticked with an x; Deluxe Double: Wi-Fi, typed TRUE.
      for (let n = 2; n <= 4; n++) {
        for (let col = CATALOG.hotelColumn; col <= 6; col++) {
          ws.getCell(n, col).value = null;
        }
      }
      ws.getCell(3, CATALOG.hotelColumn).value = 'x';
      ws.getCell(2, CATALOG.firstRoomTypeColumn).value = true;
      // A column with no room type in its row of "Loại phòng".
      ws.getCell(4, CATALOG.firstRoomTypeColumn + 5).value = '✓';
    });
    const { parsed, errors, warnings } = await parseHotelWorkbook(
      file,
      catalog,
    );

    expect(errors).toEqual([]);
    expect(parsed!.amenityIds).toEqual([uuid(1, 1)]);
    expect(parsed!.roomTypes.map((t) => t.amenityIds)).toEqual([
      [uuid(1, 0)],
      [],
    ]);
    expect(warnings).toEqual([
      {
        sheet: SHEET.catalog,
        cell: 'I1',
        message:
          'Cột này có đánh dấu nhưng dòng 7 của sheet Loại phòng trống: các đánh dấu này bị bỏ qua',
      },
    ]);
  });

  it('refuses more rooms than the hotel declares', async () => {
    const file = await workbook((book) =>
      setField(book, SHEET.hotel, 'totalRooms', '12'),
    );
    const { parsed, errors } = await parseHotelWorkbook(file, catalog);

    expect(parsed).toBeNull();
    expect(errors).toEqual([
      {
        sheet: SHEET.hotel,
        cell: 'C15',
        message: 'Tổng số phòng 12 ít hơn 15 phòng ở sheet Phòng',
      },
    ]);
  });

  it('refuses a duplicated room type name', async () => {
    const file = await workbook((book) =>
      book
        .getWorksheet(SHEET.roomTypes)!
        .addRow([
          'deluxe  double',
          '',
          '2',
          '20',
          '700000',
          'Giường đôi x1',
          '',
        ]),
    );
    const { errors } = await parseHotelWorkbook(file, catalog);

    expect(errors).toEqual([
      {
        sheet: SHEET.roomTypes,
        cell: 'A4',
        message: 'Tên loại phòng "deluxe  double" bị trùng',
      },
    ]);
  });

  it('refuses a workbook whose columns or sheets were changed', async () => {
    const moved = await workbook(
      (book) => (book.getWorksheet(SHEET.rooms)!.getCell('B1').value = 'Tầng'),
    );
    expect((await parseHotelWorkbook(moved, catalog)).errors).toEqual([
      {
        sheet: SHEET.rooms,
        cell: 'B1',
        message: 'Cột phải là "Số phòng": hãy dùng file mẫu',
      },
    ]);

    const renamed = await workbook(
      (book) => (book.getWorksheet(SHEET.rooms)!.name = 'Rooms'),
    );
    expect((await parseHotelWorkbook(renamed, catalog)).errors).toEqual([
      {
        sheet: SHEET.rooms,
        cell: '',
        message: 'Thiếu sheet "Phòng": hãy dùng file mẫu',
      },
    ]);
  });

  it('refuses a file that is not a workbook', async () => {
    const { parsed, errors } = await parseHotelWorkbook(
      Buffer.from('PK\x03\x04 not really'),
      catalog,
    );

    expect(parsed).toBeNull();
    expect(errors[0].message).toContain('Không đọc được file Excel');
  });
});
