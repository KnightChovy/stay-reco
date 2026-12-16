import ExcelJS from 'exceljs';
import type { HotelImportResult, VerificationDraft } from '@stayreco/shared';
import { createTestApp, FILES } from './helpers';

const XLSX =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Onboarding by Excel: template, import of the information and the verification draft, import again over a DRAFT. */
describe('Hotel import from Excel (e2e)', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  const template = async (token: string, example = true) =>
    (
      await t
        .api()
        .get(`/api/v1/hotels/import/template?example=${example}`)
        .set(auth(token))
        .buffer(true)
        .parse((response, done) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer) => chunks.push(chunk));
          response.on('end', () => done(null, Buffer.concat(chunks)));
        })
        .expect(200)
    ).body as Buffer;

  /** The example workbook, changed by `edit`. */
  const workbook = async (
    token: string,
    edit?: (book: ExcelJS.Workbook) => void,
  ) => {
    const file = await template(token);
    if (!edit) return file;
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(file as unknown as ExcelJS.Buffer);
    edit(book);
    return Buffer.from(await book.xlsx.writeBuffer());
  };
  const setField = (
    book: ExcelJS.Workbook,
    sheet: string,
    key: string,
    value: ExcelJS.CellValue,
  ) => {
    const ws = book.getWorksheet(sheet)!;
    for (let n = 2; n <= ws.rowCount; n++) {
      if (ws.getRow(n).getCell(1).value === key) {
        ws.getRow(n).getCell(3).value = value;
        return;
      }
    }
    throw new Error(`No row ${key}`);
  };

  const upload = (
    token: string,
    file: Buffer,
    path = '/api/v1/hotels/import',
    query = '',
  ) =>
    t
      .api()
      .post(`${path}${query}`)
      .set(auth(token))
      .attach('file', file, { filename: 'hotel.xlsx', contentType: XLSX });

  beforeAll(async () => {
    t = await createTestApp();
    // Catalog tables are not touched by reset(), so give them a known content once.
    await t.prisma.$executeRawUnsafe(
      'TRUNCATE TABLE amenity, bed_type RESTART IDENTITY CASCADE',
    );
    await t.prisma.amenity.createMany({
      data: [
        { name: 'Wi-Fi miễn phí', icon: 'wifi', category: 'Chung' },
        { name: 'Hồ bơi', icon: 'waves', category: 'Thư giãn' },
        { name: 'Bãi đỗ xe', icon: 'car', category: 'Chung' },
      ],
    });
    await t.prisma.bedType.createMany({
      data: [
        { name: 'Giường đôi', capacity: 2 },
        { name: 'Giường đơn', capacity: 1 },
      ],
    });
  });

  beforeEach(() => t.reset());

  afterAll(() => t.app.close());

  it('gives partners the workbook, with the amenities to tick and the bed names to pick from', async () => {
    const partner = await t.signIn('HOTEL_PARTNER', 'owner@hotel.test');
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(
      (await template(partner.token, false)) as unknown as ExcelJS.Buffer,
    );

    expect(book.worksheets.map((w) => w.name)).toEqual([
      'Hướng dẫn',
      'Khách sạn',
      'Loại phòng',
      'Phòng',
      'Xác minh',
      'Danh mục',
      'Danh mục giường',
    ]);
    // Amenities by group, a tick column for the hotel and one per room type, named after sheet "Loại phòng".
    const ticks = book.getWorksheet('Danh mục')!;
    expect(ticks.getColumn(1).values.slice(2)).toEqual([
      'Bãi đỗ xe',
      'Wi-Fi miễn phí',
      'Hồ bơi',
    ]);
    expect(ticks.getColumn(2).values.slice(2)).toEqual([
      'Chung',
      'Chung',
      'Thư giãn',
    ]);
    expect(ticks.getCell('C1').value).toBe('Khách sạn');
    // Blank until that row of "Loại phòng" has a name (Excel works it out on opening).
    expect(ticks.getCell('D1').value).toMatchObject({
      formula: `IF('Loại phòng'!A2="","",'Loại phòng'!A2)`,
    });
    expect(ticks.getCell('C2').dataValidation).toMatchObject({
      type: 'list',
      formulae: ['"✓"'],
    });
    expect(
      book.getWorksheet('Danh mục giường')!.getColumn(1).values.slice(2),
    ).toEqual(['Giường đôi', 'Giường đơn']);
    expect(book.getWorksheet('Phòng')!.rowCount).toBe(1);

    const customer = await t.signIn('CUSTOMER', 'guest@mail.test');
    await t
      .api()
      .get('/api/v1/hotels/import/template')
      .set(auth(customer.token))
      .expect(403);
  });

  it('checks a workbook without writing anything on a dry run', async () => {
    const partner = await t.signIn('HOTEL_PARTNER', 'owner@hotel.test');
    const res = await upload(
      partner.token,
      await workbook(partner.token),
      undefined,
      '?dryRun=true',
    ).expect(201);

    expect(res.body.data).toEqual({
      dryRun: true,
      hotelId: null,
      hotelName: 'StayReco Demo Riverside',
      roomTypes: 2,
      rooms: 15,
      amenities: 3,
      draft: { missing: [] },
      warnings: [],
    });
    expect(await t.prisma.hotel.count()).toBe(0);
  });

  it('creates a DRAFT hotel with its rooms, and keeps the verification information as a draft', async () => {
    const partner = await t.signIn('HOTEL_PARTNER', 'owner@hotel.test');
    const file = await workbook(partner.token, (book) =>
      setField(book, 'Xác minh', 'legal.taxCode', ''),
    );
    const res = await upload(partner.token, file).expect(201);
    const result = res.body.data as HotelImportResult;

    expect(result).toMatchObject({
      dryRun: false,
      roomTypes: 2,
      rooms: 15,
      draft: { missing: ['legal.taxCode'] },
    });
    expect(result.warnings).toEqual([
      {
        sheet: 'Xác minh',
        cell: 'C3',
        message: 'Mã số thuế: chưa nhập, cần bổ sung trước khi gửi duyệt',
      },
    ]);

    const hotel = (
      await t
        .api()
        .get(`/api/v1/hotels/${result.hotelId}`)
        .set(auth(partner.token))
        .expect(200)
    ).body.data;
    expect(hotel).toMatchObject({
      name: 'StayReco Demo Riverside',
      status: 'DRAFT',
      checkInTime: '14:00',
      roomConfig: { totalRooms: 20, basePrice: 800000 },
      policies: { pets: 'Không nhận thú cưng.' },
      cancellationPolicy: { freeCancellationDays: 1, feePercent: 100 },
      lateCheckoutPolicy: { graceMinutes: 30, cutoffTime: '18:00' },
    });
    expect(hotel.amenities).toHaveLength(3);
    expect(
      (
        await t.prisma.roomTypeAmenity.findMany({
          where: { roomType: { hotelId: result.hotelId! } },
        })
      ).length,
    ).toBe(5);
    const types = await t.prisma.roomType.findMany({
      where: { hotelId: result.hotelId! },
      include: { rooms: true, roomTypeBeds: true, prices: true },
      orderBy: { name: 'asc' },
    });
    expect(
      types.map((rt) => [
        rt.name,
        rt.rooms.length,
        rt.roomTypeBeds.length,
        Number(rt.prices[0].pricePerNight),
      ]),
    ).toEqual([
      ['Deluxe Double', 10, 1, 900000],
      ['Family Suite', 5, 2, 1500000],
    ]);

    const draft = (
      await t
        .api()
        .get(`/api/v1/hotels/${result.hotelId}/verification-draft`)
        .set(auth(partner.token))
        .expect(200)
    ).body.data as VerificationDraft;
    expect(draft.legal).toMatchObject({
      legalName: 'Công ty TNHH Du lịch Sông Hàn',
    });
    expect(draft.legal.taxCode).toBeUndefined();
    expect(draft.beneficiary.accountNumber).toBe('0041000123456');
    expect(draft.property).toMatchObject({ physicalRooms: 20, starRating: 3 });
    expect(draft.missing).toEqual(['legal.taxCode']);
    // The account number is stored encrypted, like a submitted request's.
    const stored = await t.prisma.hotelProperties.findFirstOrThrow({
      where: {
        hotelId: result.hotelId!,
        propertyKey: 'draft.beneficiary.accountNumber',
      },
    });
    expect(stored.propertyValue).not.toContain('0041000123456');
  });

  it('answers every problem with its cell, and writes nothing', async () => {
    const partner = await t.signIn('HOTEL_PARTNER', 'owner@hotel.test');
    const file = await workbook(partner.token, (book) => {
      setField(book, 'Khách sạn', 'email', 'not-an-email');
      book.getWorksheet('Phòng')!.addRow(['Penthouse', '901', '', '']);
    });
    const res = await upload(partner.token, file).expect(400);

    expect(res.body).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [
        {
          field: 'Khách sạn!C11',
          message: 'Email khách sạn: Email không hợp lệ',
        },
        {
          field: 'Phòng!A4',
          message: 'Không có loại phòng "Penthouse" ở sheet Loại phòng',
        },
      ],
    });
    expect(await t.prisma.hotel.count()).toBe(0);
  });

  it('accepts only a real workbook', async () => {
    const partner = await t.signIn('HOTEL_PARTNER', 'owner@hotel.test');
    const res = await t
      .api()
      .post('/api/v1/hotels/import')
      .set(auth(partner.token))
      .attach('file', FILES.pdf, { filename: 'hotel.xlsx', contentType: XLSX })
      .expect(400);
    expect(res.body.code).toBe('UPLOAD_INVALID_FILE');
  });

  it('imports again over a DRAFT hotel: room types matched by name keep their photos, the others go', async () => {
    const partner = await t.signIn('HOTEL_PARTNER', 'owner@hotel.test');
    const hotelId = (
      await upload(partner.token, await workbook(partner.token)).expect(201)
    ).body.data.hotelId as string;
    const deluxe = await t.prisma.roomType.findFirstOrThrow({
      where: { hotelId, name: 'Deluxe Double' },
    });
    const family = await t.prisma.roomType.findFirstOrThrow({
      where: { hotelId, name: 'Family Suite' },
    });
    for (const roomType of [deluxe, family]) {
      await t
        .api()
        .post(`/api/v1/room-types/${roomType.roomTypeId}/images`)
        .set(auth(partner.token))
        .attach('file', FILES.png, 'room.png')
        .expect(201);
    }
    const familyPhoto = (
      await t.prisma.roomTypeImage.findFirstOrThrow({
        where: { roomTypeId: family.roomTypeId },
      })
    ).storageKey;

    const changed = await workbook(partner.token, (book) => {
      setField(book, 'Khách sạn', 'checkInTime', '');
      setField(book, 'Khách sạn', 'policy.pets', '');
      const types = book.getWorksheet('Loại phòng')!;
      types.getCell('E2').value = '950000';
      types.spliceRows(3, 1);
      book.getWorksheet('Phòng')!.spliceRows(3, 1);
    });
    const res = await upload(
      partner.token,
      changed,
      `/api/v1/hotels/${hotelId}/import`,
    ).expect(201);
    expect(res.body.data).toMatchObject({ hotelId, roomTypes: 1, rooms: 10 });

    const types = await t.prisma.roomType.findMany({
      where: { hotelId },
      include: {
        _count: { select: { rooms: true, roomTypeImages: true } },
        prices: true,
      },
    });
    expect(types).toHaveLength(1);
    expect(types[0]).toMatchObject({
      roomTypeId: deluxe.roomTypeId,
      _count: { rooms: 10, roomTypeImages: 1 },
    });
    expect(Number(types[0].prices[0].pricePerNight)).toBe(950000);
    expect(t.storage.deleted).toEqual([familyPhoto]);

    const hotel = (
      await t
        .api()
        .get(`/api/v1/hotels/${hotelId}`)
        .set(auth(partner.token))
        .expect(200)
    ).body.data;
    expect(hotel.checkInTime).toBeNull();
    expect(hotel.policies.pets).toBeUndefined();
  });

  it('imports again only over a DRAFT hotel of the partner', async () => {
    const partner = await t.signIn('HOTEL_PARTNER', 'owner@hotel.test');
    const file = await workbook(partner.token);
    const hotelId = (await upload(partner.token, file).expect(201)).body.data
      .hotelId as string;

    const other = await t.signIn('HOTEL_PARTNER', 'other@hotel.test');
    await upload(other.token, file, `/api/v1/hotels/${hotelId}/import`).expect(
      404,
    );
    await t
      .api()
      .get(`/api/v1/hotels/${hotelId}/verification-draft`)
      .set(auth(other.token))
      .expect(404);

    await t.prisma.hotel.update({
      where: { hotelId },
      data: { status: 'PENDING_VERIFICATION' },
    });
    const res = await upload(
      partner.token,
      file,
      `/api/v1/hotels/${hotelId}/import`,
    ).expect(409);
    expect(res.body.code).toBe('HOTEL_STATUS_CONFLICT');
  });

  it('refuses the same hotel twice, already on the dry run, and names the hotel to import over instead', async () => {
    const partner = await t.signIn('HOTEL_PARTNER', 'owner@hotel.test');
    const file = await workbook(partner.token);
    const hotelId = (await upload(partner.token, file).expect(201)).body.data
      .hotelId as string;

    for (const query of ['?dryRun=true', '']) {
      const res = await upload(partner.token, file, undefined, query).expect(
        409,
      );
      expect(res.body).toMatchObject({
        code: 'HOTEL_DUPLICATE',
        details: [{ field: 'hotelId', message: hotelId }],
      });
    }
    expect(await t.prisma.hotel.count()).toBe(1);

    // Over that draft it is the same hotel, not a second one; another partner is not compared with.
    await upload(
      partner.token,
      file,
      `/api/v1/hotels/${hotelId}/import`,
    ).expect(201);
    const other = await t.signIn('HOTEL_PARTNER', 'other@hotel.test');
    await upload(other.token, file).expect(201);
    expect(await t.prisma.hotel.count()).toBe(2);
  });

  describe('documents of the draft', () => {
    type Docs = {
      documents: { id: string; documentType: string; fileName: string }[];
      missingDocuments: string[];
    };
    const draftPath = (hotelId: string) =>
      `/api/v1/hotels/${hotelId}/verification-draft`;
    const addDocuments = (
      token: string,
      hotelId: string,
      files: [Buffer, string][],
    ) => {
      const req = t
        .api()
        .post(`${draftPath(hotelId)}/documents`)
        .set(auth(token));
      for (const [content, name] of files)
        void req.attach('files', content, name);
      return req;
    };
    const getDraft = async (token: string, hotelId: string) =>
      (await t.api().get(draftPath(hotelId)).set(auth(token)).expect(200)).body
        .data as VerificationDraft;
    const submitDraft = (token: string, hotelId: string, body: object) =>
      t
        .api()
        .post(`${draftPath(hotelId)}/submit`)
        .set(auth(token))
        .send(body);
    const importHotel = async (
      token: string,
      edit?: (book: ExcelJS.Workbook) => void,
    ) =>
      (await upload(token, await workbook(token, edit)).expect(201)).body.data
        .hotelId as string;
    const many = (count: number, from = 0) =>
      Array.from({ length: count }, (_, i): [Buffer, string] => [
        FILES.pdf,
        `khac-${from + i}.pdf`,
      ]);

    it('takes several files at once, reads their type from the name, and submits the draft for review', async () => {
      const partner = await t.signIn('HOTEL_PARTNER', 'owner@hotel.test');
      const hotelId = await importHotel(partner.token);
      expect((await getDraft(partner.token, hotelId)).missingDocuments).toEqual(
        ['BUSINESS_LICENSE', 'FIRE_SAFETY', 'SECURITY_CERTIFICATE'],
      );

      const first = await addDocuments(partner.token, hotelId, [
        [FILES.pdf, 'Giấy phép kinh doanh.pdf'],
        [FILES.pdf, 'PCCC.pdf'],
        [FILES.png, 'scan_001.png'],
      ]).expect(201);
      expect(first.body.data).toMatchObject({
        uploaded: [
          {
            documentType: 'BUSINESS_LICENSE',
            fileName: 'Giấy phép kinh doanh.pdf',
            guessed: true,
          },
          { documentType: 'FIRE_SAFETY', fileName: 'PCCC.pdf', guessed: true },
          { documentType: 'OTHER', fileName: 'scan_001.png', guessed: false },
        ],
        replaced: [],
        missingDocuments: ['SECURITY_CERTIFICATE'],
      });
      expect(t.storage.uploads).toEqual(
        Array(3).fill({
          folder: `stayreco/verification/${partner.id}`,
          private: true,
        }),
      );

      // Not complete yet: the security certificate is missing.
      const early = await submitDraft(partner.token, hotelId, {
        commitment: true,
      }).expect(400);
      expect(early.body.code).toBe('VERIFICATION_DOCUMENTS_MISSING');

      // The scan was the security certificate.
      const scan = (first.body.data as Docs).documents[2];
      const patched = await t
        .api()
        .patch(`${draftPath(hotelId)}/documents/${scan.id}`)
        .set(auth(partner.token))
        .send({ documentType: 'SECURITY_CERTIFICATE' })
        .expect(200);
      expect((patched.body.data as Docs).missingDocuments).toEqual([]);

      // A newer business license takes the place of the first one.
      const again = await addDocuments(partner.token, hotelId, [
        [FILES.jpg, 'GPKD mới.jpg'],
      ]).expect(201);
      expect(again.body.data.replaced).toEqual(['Giấy phép kinh doanh.pdf']);
      expect(t.storage.deleted).toHaveLength(1);
      expect(
        (again.body.data as Docs).documents.map((d) => d.fileName),
      ).toEqual(['PCCC.pdf', 'scan_001.png', 'GPKD mới.jpg']);

      // Importing the workbook again keeps the documents.
      await upload(
        partner.token,
        await workbook(partner.token),
        `/api/v1/hotels/${hotelId}/import`,
      ).expect(201);
      expect((await getDraft(partner.token, hotelId)).documents).toHaveLength(
        3,
      );

      await submitDraft(partner.token, hotelId, {}).expect(400);
      const submitted = await submitDraft(partner.token, hotelId, {
        commitment: true,
      }).expect(201);
      expect(submitted.body.data).toMatchObject({
        requestType: 'INITIAL',
        status: 'PENDING',
      });
      expect(
        (
          submitted.body.data as { documents: { documentType: string }[] }
        ).documents
          .map((d) => d.documentType)
          .sort(),
      ).toEqual(['BUSINESS_LICENSE', 'FIRE_SAFETY', 'SECURITY_CERTIFICATE']);
      const hotel = await t.prisma.hotel.findUniqueOrThrow({
        where: { hotelId },
      });
      expect(hotel.status).toBe('PENDING_VERIFICATION');

      // The request holds everything now; the draft is gone and cannot be changed.
      expect(await getDraft(partner.token, hotelId)).toMatchObject({
        legal: {},
        documents: [],
      });
      const late = await addDocuments(partner.token, hotelId, [
        [FILES.pdf, 'PCCC.pdf'],
      ]).expect(409);
      expect(late.body.code).toBe('HOTEL_STATUS_CONFLICT');
    });

    it('refuses two files of one type at once, wrong files, more than ten files, and other partners', async () => {
      const partner = await t.signIn('HOTEL_PARTNER', 'owner@hotel.test');
      const hotelId = await importHotel(partner.token);

      const twice = await addDocuments(partner.token, hotelId, [
        [FILES.pdf, 'PCCC tầng 1.pdf'],
        [FILES.pdf, 'PCCC tầng 2.pdf'],
      ]).expect(400);
      expect(twice.body.details).toEqual([
        {
          field: 'files.1',
          message:
            'PCCC tầng 2.pdf và PCCC tầng 1.pdf cùng là "Giấy chứng nhận PCCC": tải từng tệp riêng hoặc đổi tên tệp.',
        },
      ]);
      expect(t.storage.uploads).toEqual([]);

      const text = await addDocuments(partner.token, hotelId, [
        [FILES.text, 'GPKD.pdf'],
      ]).expect(400);
      expect(text.body.code).toBe('UPLOAD_INVALID_FILE');
      await addDocuments(partner.token, hotelId, many(11)).expect(400);

      // Ten files fill the draft.
      await addDocuments(partner.token, hotelId, many(10)).expect(201);
      const full = await addDocuments(
        partner.token,
        hotelId,
        many(1, 10),
      ).expect(400);
      expect(full.body.details).toEqual([
        {
          field: 'files',
          message: 'Hồ sơ giữ tối đa 10 tệp; xoá bớt tệp cũ rồi tải lại.',
        },
      ]);

      const { documents } = await getDraft(partner.token, hotelId);
      const removed = await t
        .api()
        .delete(`${draftPath(hotelId)}/documents/${documents[0].id}`)
        .set(auth(partner.token))
        .expect(200);
      expect((removed.body.data as Docs).documents).toHaveLength(9);
      expect(t.storage.deleted).toHaveLength(1);

      const unknown = await t
        .api()
        .patch(`${draftPath(hotelId)}/documents/${documents[0].id}`)
        .set(auth(partner.token))
        .send({ documentType: 'FIRE_SAFETY' })
        .expect(404);
      expect(unknown.body.code).toBe('VERIFICATION_NOT_FOUND');
      await t
        .api()
        .patch(`${draftPath(hotelId)}/documents/${documents[1].id}`)
        .set(auth(partner.token))
        .send({ documentType: 'PHOTO' })
        .expect(400);

      const other = await t.signIn('HOTEL_PARTNER', 'other@hotel.test');
      await addDocuments(other.token, hotelId, [
        [FILES.pdf, 'PCCC.pdf'],
      ]).expect(404);
      await t
        .api()
        .delete(`${draftPath(hotelId)}/documents/${documents[1].id}`)
        .set(auth(other.token))
        .expect(404);
      await submitDraft(other.token, hotelId, { commitment: true }).expect(404);
    });

    it('names the fields still missing before submitting', async () => {
      const partner = await t.signIn('HOTEL_PARTNER', 'owner@hotel.test');
      const hotelId = await importHotel(partner.token, (book) =>
        setField(book, 'Xác minh', 'legal.taxCode', ''),
      );
      await addDocuments(partner.token, hotelId, [
        [FILES.pdf, 'GPKD.pdf'],
        [FILES.pdf, 'PCCC.pdf'],
        [FILES.pdf, 'ANTT.pdf'],
      ]).expect(201);

      const res = await submitDraft(partner.token, hotelId, {
        commitment: true,
      }).expect(400);
      expect(res.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [{ field: 'legal.taxCode' }],
      });
    });
  });
});
