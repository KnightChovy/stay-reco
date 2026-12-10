import ExcelJS from 'exceljs';
import {
  cancellationPolicySchema,
  createHotelSchema,
  createRoomsBulkSchema,
  createRoomTypeSchema,
  expandRoomNumbers,
  hotelPoliciesSchema,
  lateCheckoutPolicySchema,
  roomConfigSchema,
  verificationDraftSchema,
  type CancellationPolicyInput,
  type CreateHotelInput,
  type CreateRoomTypeInput,
  type LateCheckoutPolicyInput,
  type RoomConfigInput,
  type VerificationDraftInput,
  type z,
} from '@stayreco/shared';
import {
  CATALOG,
  cellText,
  columnLetter,
  type Field,
  HOTEL_FIELDS,
  isTicked,
  TICK,
  ROOM_COLUMNS,
  ROOM_TYPE_COLUMNS,
  SHEET,
  VERIFICATION_FIELDS,
} from './hotel-workbook';

/** A problem at a cell, for the partner (Vietnamese). */
export interface Problem {
  sheet: string;
  cell: string;
  message: string;
}

/** Catalog names (see `nameKey`) to their ids. */
export interface CatalogIds {
  amenities: Map<string, string>;
  bedTypes: Map<string, string>;
}

export interface ParsedRooms {
  roomTypeName: string;
  numbers: string[];
  floor?: number;
  notes?: string;
}

export interface ParsedHotel {
  hotel: CreateHotelInput;
  roomConfig: RoomConfigInput;
  amenityIds: string[];
  policies: Record<string, string>;
  cancellation: CancellationPolicyInput | null;
  lateCheckout: LateCheckoutPolicyInput | null;
  roomTypes: CreateRoomTypeInput[];
  rooms: ParsedRooms[];
  draft: VerificationDraftInput;
  /** Required verification fields still empty, e.g. "legal.taxCode". */
  draftMissing: string[];
}

export interface ParseResult {
  parsed: ParsedHotel | null;
  errors: Problem[];
  warnings: Problem[];
}

/** Names compare case-, space- and Unicode-form-insensitively: "wi-fi  miễn phí" is "Wi-Fi miễn phí". */
export const nameKey = (name: string) =>
  name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

/** Hints for the fields whose format the schemas check with a pattern. */
const FORMAT: Record<string, string> = {
  phone: 'Số điện thoại 8–20 ký tự số, có thể có dấu cách, dấu gạch, dấu +',
  'legal.contactPhone':
    'Số điện thoại 8–20 ký tự số, có thể có dấu cách, dấu gạch, dấu +',
  'legal.taxCode': 'Mã số thuế gồm 10 số, hoặc 13 số dạng 0123456789-001',
  'legal.representativeIdNumber':
    'Số CCCD/hộ chiếu gồm 8–12 chữ in hoa hoặc số',
  'beneficiary.accountNumber': 'Số tài khoản gồm 6–20 chữ số',
  checkInTime: 'Giờ dạng HH:mm, ví dụ 14:00',
  checkOutTime: 'Giờ dạng HH:mm, ví dụ 12:00',
  lateCutoffTime: 'Giờ dạng HH:mm, ví dụ 18:00',
};

const CUSTOM: Record<string, string> = {
  'latitude and longitude must be sent together':
    'Nhập cả vĩ độ và kinh độ, hoặc để trống cả hai',
  'afterCutoffPercent must not be below beforeCutoffPercent':
    'Phí sau mốc không được thấp hơn phí trước mốc',
  'at most 2 decimal places': 'Tối đa 2 chữ số thập phân',
  'bed types must be unique': 'Mỗi loại giường chỉ ghi một lần',
};

/** A zod issue in Vietnamese. */
function vietnamese(issue: z.core.$ZodIssue, key: string): string {
  switch (issue.code) {
    case 'invalid_type':
      return issue.message.includes('undefined')
        ? 'Bắt buộc nhập'
        : 'Sai kiểu dữ liệu';
    case 'too_small':
      if (issue.origin === 'string') {
        return Number(issue.minimum) <= 1
          ? 'Bắt buộc nhập'
          : `Tối thiểu ${issue.minimum} ký tự`;
      }
      return issue.origin === 'array'
        ? `Cần ít nhất ${issue.minimum}`
        : `Tối thiểu ${issue.minimum}`;
    case 'too_big':
      if (issue.origin === 'string') return `Tối đa ${issue.maximum} ký tự`;
      return `Tối đa ${issue.maximum}`;
    case 'invalid_format':
      if (issue.format === 'email') return 'Email không hợp lệ';
      if (issue.format === 'url')
        return 'Website phải bắt đầu bằng http:// hoặc https://';
      return FORMAT[key] ?? 'Sai định dạng';
    case 'custom':
      return CUSTOM[issue.message] ?? issue.message;
    default:
      return FORMAT[key] ?? 'Giá trị không hợp lệ';
  }
}

type Converted = { value?: unknown; error?: string };

/** The text of a cell as the value its field expects; an empty cell is undefined. */
function convert(field: Field, text: string): Converted {
  if (text === '') return {};
  switch (field.kind ?? 'text') {
    case 'int':
    case 'decimal': {
      const n = Number(text.replace(/\s/g, '').replace(',', '.'));
      if (!Number.isFinite(n)) return { error: 'Phải là số' };
      if (field.kind === 'int' && !Number.isInteger(n))
        return { error: 'Phải là số nguyên' };
      return { value: n };
    }
    case 'money': {
      const digits = text.replace(/[\s.,₫]|vnđ|vnd|đ/gi, '');
      if (!/^\d+$/.test(digits))
        return { error: 'Phải là số tiền (VND), ví dụ 800000' };
      return { value: Number(digits) };
    }
    case 'time': {
      // A time in a number-formatted cell comes as the fraction of a day (0.5 is 12:00).
      if (/^0?\.\d+$|^0$/.test(text)) {
        const minutes = Math.round(Number(text) * 24 * 60);
        const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
        return { value: `${hh}:${String(minutes % 60).padStart(2, '0')}` };
      }
      const m = /^(\d{1,2})\s*[:hH.]\s*(\d{2})$/.exec(text);
      if (!m) return { error: FORMAT[field.key] ?? 'Giờ dạng HH:mm' };
      return { value: `${m[1].padStart(2, '0')}:${m[2]}` };
    }
    default:
      return { value: text };
  }
}

/** A single-record sheet: field key (column A) → value (column C) and its row. */
interface RecordSheet {
  sheet: string;
  rows: Map<string, number>;
  values: Map<string, unknown>;
  /** Cells already reported as unreadable ("Phải là số"): the schema would only add "Bắt buộc nhập" for them. */
  unreadable: Set<string>;
}

/** The room-number problems of `expandRoomNumbers` (English, shared with the API) in Vietnamese. */
const ROOM_NUMBER_PROBLEMS: [RegExp, (...m: string[]) => string][] = [
  [/^name at least one room$/, () => 'Bắt buộc nhập'],
  [
    /^"(.*)": both ends need the same prefix$/,
    (x) => `"${x}": hai đầu khoảng phải cùng chữ đứng trước`,
  ],
  [
    /^"(.*)": the range goes down$/,
    (x) => `"${x}": khoảng số phòng phải tăng dần`,
  ],
  [/^at most (\d+) rooms at once$/, (n) => `Tối đa ${n} phòng mỗi lần`],
  [/^"(.*)" is longer than 20 characters$/, (x) => `"${x}" dài quá 20 ký tự`],
  [/^written twice: (.*)$/, (list) => `Ghi trùng: ${list}`],
];

export function roomNumberProblem(message: string): string {
  for (const [pattern, say] of ROOM_NUMBER_PROBLEMS) {
    const m = pattern.exec(message);
    if (m) return say(...m.slice(1));
  }
  return message;
}

export async function parseHotelWorkbook(
  file: Buffer,
  catalog: CatalogIds,
): Promise<ParseResult> {
  const errors: Problem[] = [];
  const warnings: Problem[] = [];
  const book = new ExcelJS.Workbook();
  try {
    await book.xlsx.load(file as unknown as ExcelJS.Buffer);
  } catch {
    return {
      parsed: null,
      errors: [
        {
          sheet: '',
          cell: '',
          message: 'Không đọc được file Excel: hãy dùng file mẫu (.xlsx)',
        },
      ],
      warnings,
    };
  }
  const sheets = new Map<string, ExcelJS.Worksheet>();
  for (const name of [
    SHEET.hotel,
    SHEET.roomTypes,
    SHEET.rooms,
    SHEET.verification,
    SHEET.catalog,
  ]) {
    const ws = book.getWorksheet(name);
    if (ws) sheets.set(name, ws);
    else
      errors.push({
        sheet: name,
        cell: '',
        message: `Thiếu sheet "${name}": hãy dùng file mẫu`,
      });
  }
  if (errors.length) return { parsed: null, errors, warnings };

  const problem = (sheet: string, cell: string, message: string) =>
    errors.push({ sheet, cell, message });

  // ── single-record sheets ──
  const readRecord = (name: string, fields: Field[]): RecordSheet => {
    const ws = sheets.get(name)!;
    const byKey = new Map(fields.map((f) => [f.key, f]));
    const rows = new Map<string, number>();
    const values = new Map<string, unknown>();
    const unreadable = new Set<string>();
    ws.eachRow((row, n) => {
      const key = cellText(row.getCell(1).value);
      const field = byKey.get(key);
      if (n === 1 || !field) return;
      rows.set(key, n);
      const { value, error } = convert(field, cellText(row.getCell(3).value));
      if (error) {
        problem(name, `C${n}`, `${field.label}: ${error}`);
        unreadable.add(key);
      } else if (value !== undefined) values.set(key, value);
    });
    for (const f of fields) {
      if (f.required && !rows.has(f.key)) {
        problem(name, '', `Thiếu dòng "${f.label}": hãy dùng file mẫu`);
      }
    }
    return { sheet: name, rows, values, unreadable };
  };
  const cellOf = (r: RecordSheet, key: string) =>
    r.rows.has(key) ? `C${r.rows.get(key)}` : '';
  const fieldLabel = (fields: Field[], key: string) =>
    fields.find((f) => f.key === key)?.label ?? key;
  /** Reports the issues of a schema on a record sheet; `keyOf` maps an issue path to the field key. */
  const reportRecord = (
    r: RecordSheet,
    fields: Field[],
    result: z.ZodSafeParseResult<unknown>,
    keyOf: (path: PropertyKey[]) => string,
  ) => {
    if (result.success) return;
    for (const issue of result.error.issues) {
      const key = keyOf(issue.path);
      if (r.unreadable.has(key)) continue;
      problem(
        r.sheet,
        cellOf(r, key),
        `${fieldLabel(fields, key)}: ${vietnamese(issue, key)}`,
      );
    }
  };

  const hotelSheet = readRecord(SHEET.hotel, HOTEL_FIELDS);
  const v = (key: string) => hotelSheet.values.get(key);
  const before = errors.length;

  const hotelInput = Object.fromEntries(
    Object.keys(createHotelSchema.shape)
      .filter((k) => v(k) !== undefined)
      .map((k) => [k, v(k)]),
  );
  const hotel = createHotelSchema.safeParse(hotelInput);
  reportRecord(hotelSheet, HOTEL_FIELDS, hotel, (p) => String(p[0] ?? 'name'));
  const roomConfig = roomConfigSchema.safeParse({
    totalRooms: v('totalRooms'),
    basePrice: v('basePrice'),
  });
  reportRecord(hotelSheet, HOTEL_FIELDS, roomConfig, (p) => String(p[0]));

  const ticks = readTicks(
    sheets.get(SHEET.catalog)!,
    catalog.amenities,
    problem,
  );

  let cancellation: CancellationPolicyInput | null = null;
  if (
    v('freeCancellationDays') !== undefined ||
    v('cancellationFeePercent') !== undefined
  ) {
    if (v('cancellationFeePercent') === undefined) {
      problem(
        SHEET.hotel,
        cellOf(hotelSheet, 'cancellationFeePercent'),
        'Phí huỷ sau hạn (%): cần nhập khi có số ngày huỷ miễn phí',
      );
    } else {
      const r = cancellationPolicySchema.safeParse({
        freeCancellationDays: v('freeCancellationDays') ?? null,
        feePercent: v('cancellationFeePercent'),
      });
      reportRecord(hotelSheet, HOTEL_FIELDS, r, (p) =>
        p[0] === 'feePercent'
          ? 'cancellationFeePercent'
          : 'freeCancellationDays',
      );
      if (r.success) cancellation = r.data;
    }
  }

  const LATE: Record<string, string> = {
    graceMinutes: 'lateGraceMinutes',
    cutoffTime: 'lateCutoffTime',
    beforeCutoffPercent: 'lateBeforeCutoffPercent',
    afterCutoffPercent: 'lateAfterCutoffPercent',
  };
  let lateCheckout: LateCheckoutPolicyInput | null = null;
  const lateGiven = Object.values(LATE).filter((k) => v(k) !== undefined);
  if (lateGiven.length) {
    const r = lateCheckoutPolicySchema.safeParse(
      Object.fromEntries(
        Object.entries(LATE).map(([field, key]) => [field, v(key)]),
      ),
    );
    reportRecord(
      hotelSheet,
      HOTEL_FIELDS,
      r,
      (p) => LATE[String(p[0])] ?? 'lateGraceMinutes',
    );
    if (r.success) lateCheckout = r.data;
  }

  const policyEntries = HOTEL_FIELDS.filter(
    (f) => f.key.startsWith('policy.') && v(f.key) !== undefined,
  ).map((f) => [f.key.slice('policy.'.length), v(f.key) as string] as const);
  const policies = hotelPoliciesSchema.safeParse({
    policies: Object.fromEntries(policyEntries),
  });
  reportRecord(
    hotelSheet,
    HOTEL_FIELDS,
    policies,
    (p) => `policy.${String(p[1] ?? 'other')}`,
  );
  const hotelOk = errors.length === before;

  // ── room types ──
  const typeColumns = new Map(ROOM_TYPE_COLUMNS.map((c, i) => [c.key, i + 1]));
  const roomTypes: CreateRoomTypeInput[] = [];
  const typeNames = new Set<string>();
  /** Rows of "Loại phòng" with something written, bad or not. */
  const typeRows = new Set<number>();
  readTable(
    sheets.get(SHEET.roomTypes)!,
    ROOM_TYPE_COLUMNS,
    problem,
    (values, n) => {
      typeRows.add(n);
      const at = (key: string) => `${columnLetter(typeColumns.get(key)!)}${n}`;
      const name = values.get('name') as string | undefined;
      if (name && typeNames.has(nameKey(name))) {
        problem(
          SHEET.roomTypes,
          at('name'),
          `Tên loại phòng "${name}" bị trùng`,
        );
        return;
      }
      const beds: { bedTypeId: string; quantity: number }[] = [];
      const badBeds: string[] = [];
      for (const item of ((values.get('beds') as string | undefined) ?? '')
        .split(/[;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)) {
        const m = /^(.*?)\s*[x×*]\s*(\d+)$/i.exec(item);
        const bedName = m ? m[1] : item;
        const id = catalog.bedTypes.get(nameKey(bedName));
        if (!id) badBeds.push(bedName);
        else beds.push({ bedTypeId: id, quantity: m ? Number(m[2]) : 1 });
      }
      if (badBeds.length) {
        problem(
          SHEET.roomTypes,
          at('beds'),
          `Loại giường không có trong Danh mục giường: ${badBeds.join(', ')}`,
        );
      }
      // The tick column of this row's room type (row 2 is the first column).
      const amenityIds = ticks.roomTypes[n - 2] ?? [];
      if (n - 2 >= CATALOG.roomTypeColumns) {
        warnings.push({
          sheet: SHEET.roomTypes,
          cell: at('name'),
          message: `Sheet Danh mục chỉ có cột tiện ích cho ${CATALOG.roomTypeColumns} loại phòng đầu: thêm tiện ích cho loại phòng này trên màn hình sau khi nhập`,
        });
      }
      const r = createRoomTypeSchema.safeParse({
        name,
        description: values.get('description'),
        maxOccupancy: values.get('maxOccupancy'),
        areaSqm: values.get('areaSqm'),
        basePrice: values.get('basePrice'),
        beds: badBeds.length ? [] : beds,
        amenityIds,
      });
      if (!r.success) {
        for (const issue of r.error.issues) {
          const key = String(issue.path[0] ?? 'name');
          if (key === 'beds' && badBeds.length) continue;
          const col = typeColumns.get(key) ?? 1;
          problem(
            SHEET.roomTypes,
            `${columnLetter(col)}${n}`,
            `${fieldLabel(ROOM_TYPE_COLUMNS, key)}: ${vietnamese(issue, key)}`,
          );
        }
        return;
      }
      if (badBeds.length) return;
      typeNames.add(nameKey(r.data.name));
      roomTypes.push(r.data);
    },
  );
  // Ticks under a column whose row of "Loại phòng" is empty belong to no room type.
  ticks.roomTypes.forEach((ids, i) => {
    if (ids.length && !typeRows.has(i + 2)) {
      warnings.push({
        sheet: SHEET.catalog,
        cell: `${columnLetter(CATALOG.firstRoomTypeColumn + i)}1`,
        message: `Cột này có đánh dấu nhưng dòng ${i + 2} của sheet Loại phòng trống: các đánh dấu này bị bỏ qua`,
      });
    }
  });
  if (!roomTypes.length && !errors.some((e) => e.sheet === SHEET.roomTypes)) {
    warnings.push({
      sheet: SHEET.roomTypes,
      cell: '',
      message: 'Chưa có loại phòng nào: khách sạn chưa thể nhận đặt phòng',
    });
  }

  // ── rooms ──
  const roomColumns = new Map(ROOM_COLUMNS.map((c, i) => [c.key, i + 1]));
  const rooms: ParsedRooms[] = [];
  const taken = new Map<string, string>();
  readTable(sheets.get(SHEET.rooms)!, ROOM_COLUMNS, problem, (values, n) => {
    const at = (key: string) => `${columnLetter(roomColumns.get(key)!)}${n}`;
    const typeName = values.get('roomType') as string | undefined;
    if (!typeName) {
      problem(SHEET.rooms, at('roomType'), 'Loại phòng: Bắt buộc nhập');
      return;
    }
    if (!typeNames.has(nameKey(typeName))) {
      problem(
        SHEET.rooms,
        at('roomType'),
        `Không có loại phòng "${typeName}" ở sheet Loại phòng`,
      );
      return;
    }
    const r = createRoomsBulkSchema.safeParse({
      roomTypeId: '00000000-0000-4000-8000-000000000000',
      rooms: values.get('rooms') ?? '',
      floor: values.get('floor'),
      notes: values.get('notes'),
    });
    if (!r.success) {
      // One problem per cell: an empty "Số phòng" is only "Bắt buộc nhập", not also "name at least one room".
      const reported = new Set<string>();
      for (const issue of r.error.issues) {
        const key = String(issue.path[0] ?? 'rooms');
        if (reported.has(key)) continue;
        reported.add(key);
        const message =
          key === 'rooms' && issue.code === 'custom'
            ? `Số phòng: ${roomNumberProblem(issue.message)}`
            : `${fieldLabel(ROOM_COLUMNS, key)}: ${vietnamese(issue, key)}`;
        problem(SHEET.rooms, at(key), message);
      }
      return;
    }
    const { numbers } = expandRoomNumbers(r.data.rooms);
    const twice = numbers.filter((num) => taken.has(num.toLowerCase()));
    if (twice.length) {
      problem(
        SHEET.rooms,
        at('rooms'),
        `Số phòng đã có ở dòng khác: ${twice.slice(0, 10).join(', ')}`,
      );
      return;
    }
    numbers.forEach((num) => taken.set(num.toLowerCase(), typeName));
    rooms.push({
      roomTypeName: typeName,
      numbers,
      floor: r.data.floor,
      notes: r.data.notes,
    });
  });
  const roomCount = rooms.reduce((s, r) => s + r.numbers.length, 0);
  if (roomConfig.success && roomCount > roomConfig.data.totalRooms) {
    problem(
      SHEET.hotel,
      cellOf(hotelSheet, 'totalRooms'),
      `Tổng số phòng ${roomConfig.data.totalRooms} ít hơn ${roomCount} phòng ở sheet Phòng`,
    );
  }

  // ── verification draft ──
  const verification = readRecord(SHEET.verification, VERIFICATION_FIELDS);
  const draftInput: Record<string, Record<string, unknown>> = {
    legal: {},
    beneficiary: {},
    property: {},
  };
  for (const [key, value] of verification.values) {
    const [section, field] = key.split('.');
    let clean = value;
    if (key === 'legal.representativeIdNumber')
      clean = String(value).toUpperCase();
    if (key === 'beneficiary.accountNumber')
      clean = String(value).replace(/[\s.-]/g, '');
    draftInput[section][field] = clean;
  }
  const draft = verificationDraftSchema.safeParse(draftInput);
  reportRecord(
    verification,
    VERIFICATION_FIELDS,
    draft,
    (p) => `${String(p[0])}.${String(p[1])}`,
  );
  const draftMissing = VERIFICATION_FIELDS.filter(
    (f) => f.required && !verification.values.has(f.key),
  ).map((f) => f.key);
  for (const key of draftMissing) {
    warnings.push({
      sheet: SHEET.verification,
      cell: cellOf(verification, key),
      message: `${fieldLabel(VERIFICATION_FIELDS, key)}: chưa nhập, cần bổ sung trước khi gửi duyệt`,
    });
  }
  const physical = verification.values.get('property.physicalRooms');
  if (
    roomConfig.success &&
    typeof physical === 'number' &&
    physical !== roomConfig.data.totalRooms
  ) {
    warnings.push({
      sheet: SHEET.verification,
      cell: cellOf(verification, 'property.physicalRooms'),
      message: `Số phòng thực tế (${physical}) khác Tổng số phòng ở sheet Khách sạn (${roomConfig.data.totalRooms})`,
    });
  }

  if (
    errors.length ||
    !hotelOk ||
    !hotel.success ||
    !roomConfig.success ||
    !policies.success ||
    !draft.success
  ) {
    return { parsed: null, errors, warnings };
  }
  return {
    parsed: {
      hotel: hotel.data,
      roomConfig: roomConfig.data,
      amenityIds: ticks.hotel,
      policies: policies.data.policies,
      cancellation,
      lateCheckout,
      roomTypes,
      rooms,
      draft: draft.data,
      draftMissing,
    },
    errors,
    warnings,
  };
}

/**
 * The ticks of sheet "Danh mục": the amenities of the hotel, and of each room type by position (index 0 is the room
 * type of row 2 of "Loại phòng"). A cell is ticked or empty; a ticked amenity must be one of the catalog.
 */
function readTicks(
  ws: ExcelJS.Worksheet,
  amenityIds: Map<string, string>,
  problem: (sheet: string, cell: string, message: string) => void,
): { hotel: string[]; roomTypes: string[][] } {
  const result = {
    hotel: [] as string[],
    roomTypes: Array.from(
      { length: CATALOG.roomTypeColumns },
      () => [] as string[],
    ),
  };
  const header = ws.getRow(1);
  const expected: [number, string][] = [
    [CATALOG.nameColumn, CATALOG.nameHeader],
    [CATALOG.hotelColumn, CATALOG.hotelHeader],
  ];
  for (const [col, label] of expected) {
    if (nameKey(cellText(header.getCell(col).value)) !== nameKey(label)) {
      problem(
        ws.name,
        `${columnLetter(col)}1`,
        `Cột phải là "${label}": hãy dùng file mẫu`,
      );
      return result;
    }
  }
  const lastColumn = CATALOG.firstRoomTypeColumn + CATALOG.roomTypeColumns - 1;
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const ticked: number[] = [];
    for (let col = CATALOG.hotelColumn; col <= lastColumn; col++) {
      const text = cellText(row.getCell(col).value);
      if (!text) continue;
      if (isTicked(text)) ticked.push(col);
      else {
        problem(
          ws.name,
          `${columnLetter(col)}${n}`,
          `Chỉ đánh dấu ${TICK} hoặc để trống`,
        );
      }
    }
    if (!ticked.length) return;
    const name = cellText(row.getCell(CATALOG.nameColumn).value);
    const id = amenityIds.get(nameKey(name));
    if (!id) {
      problem(
        ws.name,
        `${columnLetter(CATALOG.nameColumn)}${n}`,
        name
          ? `Tiện ích "${name}" không có trong hệ thống: không sửa tên ở cột này, hãy dùng file mẫu mới`
          : 'Dòng có đánh dấu nhưng thiếu tên tiện ích',
      );
      return;
    }
    for (const col of ticked) {
      const list =
        col === CATALOG.hotelColumn
          ? result.hotel
          : result.roomTypes[col - CATALOG.firstRoomTypeColumn];
      if (!list.includes(id)) list.push(id);
    }
  });
  return result;
}

/** Rows from 2, skipping empty ones; checks the header row first, so a changed column is not read as another. */
function readTable(
  ws: ExcelJS.Worksheet,
  columns: Field[],
  problem: (sheet: string, cell: string, message: string) => void,
  onRow: (values: Map<string, unknown>, row: number) => void,
) {
  const header = ws.getRow(1);
  for (const [i, c] of columns.entries()) {
    const text = cellText(header.getCell(i + 1).value).replace(/\s*\*$/, '');
    if (nameKey(text) !== nameKey(c.label)) {
      problem(
        ws.name,
        `${columnLetter(i + 1)}1`,
        `Cột phải là "${c.label}": hãy dùng file mẫu`,
      );
      return;
    }
  }
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const values = new Map<string, unknown>();
    let empty = true;
    let bad = false;
    columns.forEach((c, i) => {
      const text = cellText(row.getCell(i + 1).value);
      if (text) empty = false;
      const { value, error } = convert(c, text);
      if (error) {
        problem(ws.name, `${columnLetter(i + 1)}${n}`, `${c.label}: ${error}`);
        bad = true;
      } else if (value !== undefined) values.set(c.key, value);
    });
    if (!empty && !bad) onRow(values, n);
  });
}
