import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DocumentType,
  type DraftDocumentUpload,
  type DraftDocuments,
  MAX_DRAFT_DOCUMENTS,
  submitVerificationSchema,
  type VerificationRequest,
} from '@stayreco/shared';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import type { RequestMeta } from '../../common/decorators/request-meta.decorator';
import { FieldCipher } from '../../common/crypto/field-cipher';
import { lockHotel } from '../../common/db/locks';
import { ErrorCode } from '../../common/errors/error-code';
import { HotelAccessService } from '../../common/hotel-access/hotel-access.service';
import type { UploadedNamedFile } from '../../common/upload/upload-file';
import type { Env } from '../../config/env';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  DRAFT_DOCUMENT_PREFIX,
  type DraftDocument,
  type DraftRow,
  documentsOf,
  draftRowSelect,
  draftRowsWhere,
  fromDraftRows,
  toDocumentRow,
  toDraftDocuments,
} from '../hotels/import/verification-draft';
import { StorageService } from '../storage/storage.service';
import {
  guessDocumentType,
  verificationFolder,
} from './verification-documents';
import { VerificationService } from './verification.service';

/** How the partner sees each type in the messages (same words as the wizard). */
const TYPE_LABELS: Record<DocumentType, string> = {
  BUSINESS_LICENSE: 'Giấy chứng nhận đăng ký kinh doanh',
  FIRE_SAFETY: 'Giấy chứng nhận PCCC',
  SECURITY_CERTIFICATE: 'Giấy chứng nhận đủ điều kiện ANTT',
  ID_CARD: 'CCCD người đại diện',
  OTHER: 'Tài liệu khác',
};

const invalid = (details: { field: string; message: string }[]) =>
  new BadRequestException({
    code: ErrorCode.VALIDATION_ERROR,
    message: 'Validation failed',
    details,
  });

const tooMany = () =>
  invalid([
    {
      field: 'files',
      message: `Hồ sơ giữ tối đa ${MAX_DRAFT_DOCUMENTS} tệp; xoá bớt tệp cũ rồi tải lại.`,
    },
  ]);

const documentNotFound = () =>
  new NotFoundException({
    code: ErrorCode.VERIFICATION_NOT_FOUND,
    message: 'Verification request or document not found',
  });

/** Only the part after the last slash, without control characters, at most 200 characters. */
const cleanFileName = (name: string) =>
  (name.split(/[\\/]/).pop() ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(-200) || 'tệp';

/** One file per type, except OTHER (decision I5). */
const isSingle = (type: DocumentType) => type !== DocumentType.OTHER;

const documentRowsWhere = (
  hotelId: string,
): Prisma.HotelPropertiesWhereInput => ({
  hotelId,
  verificationRequestId: null,
  propertyKey: { startsWith: DRAFT_DOCUMENT_PREFIX },
});

/**
 * The documents of the verification draft and its submission (decisions I1–I6, 02/12/2026): after importing the
 * workbook, the partner uploads the documents as often as needed (several files at once, the type guessed from the
 * file name), fixes a guess, and submits the draft for review. Only while the hotel is DRAFT.
 */
@Injectable()
export class VerificationDraftService {
  private readonly cipher: FieldCipher;

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HotelAccessService,
    private readonly storage: StorageService,
    private readonly verification: VerificationService,
    config: ConfigService<Env, true>,
  ) {
    this.cipher = new FieldCipher(
      config.get('BENEFICIARY_ENCRYPTION_KEY', { infer: true }),
    );
  }

  /**
   * Adds the files to the draft. A file takes the place of the draft's file of the same type; `OTHER` files add up.
   * `hotelId` was checked by `HotelAccessRequired('owner')`.
   */
  async upload(
    user: AuthUser,
    hotelId: string,
    files: UploadedNamedFile[],
  ): Promise<DraftDocumentUpload> {
    await this.access.assertPartnerNotSuspended(user.accountId);
    const incoming = files.map((file) => {
      const fileName = cleanFileName(file.name);
      return { buffer: file.buffer, fileName, ...guessDocumentType(fileName) };
    });

    // Two files of one type in a single upload: which one to keep is the partner's call.
    const clashes = incoming.flatMap((file, i) => {
      const first = incoming.findIndex(
        (f) => f.documentType === file.documentType,
      );
      return isSingle(file.documentType) && first < i
        ? [
            {
              field: `files.${i}`,
              message: `${file.fileName} và ${incoming[first].fileName} cùng là "${TYPE_LABELS[file.documentType]}": tải từng tệp riêng hoặc đổi tên tệp.`,
            },
          ]
        : [];
    });
    if (clashes.length) throw invalid(clashes);

    // Checked before uploading anything, and again under the lock.
    await this.assertDraftHotel(this.prisma, hotelId);
    const kept = (existing: DraftDocument[]) =>
      existing.filter(
        (d) =>
          !isSingle(d.documentType) ||
          !incoming.some((f) => f.documentType === d.documentType),
      );
    const before = await this.documents(this.prisma, hotelId);
    if (kept(before).length + incoming.length > MAX_DRAFT_DOCUMENTS) {
      throw tooMany();
    }

    const fileIds: string[] = [];
    try {
      for (const file of incoming) {
        fileIds.push(
          await this.storage.uploadPrivate(
            file.buffer,
            verificationFolder(user.accountId),
          ),
        );
      }
    } catch (err) {
      await this.deleteFiles(fileIds);
      throw err;
    }

    let result: {
      created: DraftDocument[];
      replaced: DraftDocument[];
      all: DraftDocument[];
    };
    try {
      result = await this.prisma.$transaction(async (tx) => {
        await lockHotel(tx, hotelId);
        await this.assertDraftHotel(tx, hotelId);
        const existing = await this.documents(tx, hotelId);
        const stay = kept(existing);
        if (stay.length + incoming.length > MAX_DRAFT_DOCUMENTS) {
          throw tooMany();
        }
        const replaced = existing.filter((d) => !stay.includes(d));
        await tx.hotelProperties.deleteMany({
          where: { hotelPropertyId: { in: replaced.map((d) => d.id) } },
        });
        // One transaction has one clock, so the order of the files is kept with a millisecond apart.
        const now = Date.now();
        // One by one: a transaction runs one query at a time.
        const created: DraftRow[] = [];
        for (const [i, file] of incoming.entries()) {
          created.push(
            await tx.hotelProperties.create({
              data: {
                ...toDocumentRow(file.documentType, fileIds[i], file.fileName),
                hotelId,
                createdAt: new Date(now + i),
              },
              select: draftRowSelect,
            }),
          );
        }
        return {
          created: documentsOf(created),
          replaced,
          all: await this.documents(tx, hotelId),
        };
      });
    } catch (err) {
      await this.deleteFiles(fileIds);
      throw err;
    }
    await this.deleteFiles(result.replaced.map((d) => d.fileId));

    const listed = toDraftDocuments(result.all);
    return {
      uploaded: toDraftDocuments(result.created).documents.map((d, i) => ({
        ...d,
        guessed: incoming[i].guessed,
      })),
      replaced: result.replaced.map((d) => d.fileName),
      ...listed,
    };
  }

  /** Corrects a guessed type; the draft's file already of that type (unless `OTHER`) is dropped. */
  async changeType(
    hotelId: string,
    documentId: string,
    documentType: DocumentType,
  ): Promise<DraftDocuments> {
    const { all, dropped } = await this.prisma.$transaction(async (tx) => {
      await lockHotel(tx, hotelId);
      await this.assertDraftHotel(tx, hotelId);
      const existing = await this.documents(tx, hotelId);
      const document = existing.find((d) => d.id === documentId);
      if (!document) throw documentNotFound();
      if (document.documentType === documentType) {
        return { all: existing, dropped: [] };
      }
      const dropped = isSingle(documentType)
        ? existing.filter((d) => d.documentType === documentType)
        : [];
      await tx.hotelProperties.deleteMany({
        where: { hotelPropertyId: { in: dropped.map((d) => d.id) } },
      });
      await tx.hotelProperties.update({
        where: { hotelPropertyId: documentId },
        data: { propertyKey: DRAFT_DOCUMENT_PREFIX + documentType },
      });
      return { all: await this.documents(tx, hotelId), dropped };
    });
    await this.deleteFiles(dropped.map((d) => d.fileId));
    return toDraftDocuments(all);
  }

  async remove(hotelId: string, documentId: string): Promise<DraftDocuments> {
    const { all, removed } = await this.prisma.$transaction(async (tx) => {
      await lockHotel(tx, hotelId);
      await this.assertDraftHotel(tx, hotelId);
      const existing = await this.documents(tx, hotelId);
      const removed = existing.find((d) => d.id === documentId);
      if (!removed) throw documentNotFound();
      await tx.hotelProperties.delete({
        where: { hotelPropertyId: documentId },
      });
      return { all: existing.filter((d) => d !== removed), removed };
    });
    await this.deleteFiles([removed.fileId]);
    return toDraftDocuments(all);
  }

  /**
   * Sends the draft for review as an ordinary request (same checks as the wizard: required fields, the three
   * required documents); the draft is cleared when the request is created.
   */
  async submit(
    user: AuthUser,
    hotelId: string,
    meta: RequestMeta,
  ): Promise<VerificationRequest> {
    const rows = await this.prisma.hotelProperties.findMany({
      where: draftRowsWhere(hotelId),
      select: draftRowSelect,
    });
    const draft = fromDraftRows(rows, this.cipher);
    if (draft.missing.length) {
      throw invalid(
        draft.missing.map((field) => ({
          field,
          message:
            'Required: fill it in the wizard or import the workbook again',
        })),
      );
    }
    const fields = submitVerificationSchema
      .pick({ legal: true, beneficiary: true, property: true })
      .safeParse({
        legal: draft.legal,
        beneficiary: draft.beneficiary,
        property: draft.property,
      });
    if (!fields.success) {
      throw invalid(
        fields.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      );
    }
    return this.verification.submit(
      user,
      hotelId,
      {
        ...fields.data,
        documents: documentsOf(rows).map((d) => ({
          documentType: d.documentType,
          fileId: d.fileId,
        })),
        commitment: true,
      },
      meta,
    );
  }

  private async documents(
    db: Pick<Prisma.TransactionClient, 'hotelProperties'>,
    hotelId: string,
  ) {
    return documentsOf(
      await db.hotelProperties.findMany({
        where: documentRowsWhere(hotelId),
        select: draftRowSelect,
      }),
    );
  }

  /** A submitted or active hotel is changed through verification requests, not the draft. */
  private async assertDraftHotel(
    db: Pick<Prisma.TransactionClient, 'hotel'>,
    hotelId: string,
  ) {
    const hotel = await db.hotel.findUniqueOrThrow({
      where: { hotelId },
      select: { status: true },
    });
    if (hotel.status !== 'DRAFT') {
      throw new ConflictException({
        code: ErrorCode.HOTEL_STATUS_CONFLICT,
        message: `The draft can be changed only while the hotel is DRAFT; this one is ${hotel.status}`,
      });
    }
  }

  private async deleteFiles(fileIds: string[]) {
    await Promise.all(fileIds.map((id) => this.storage.deletePrivate(id)));
  }
}
