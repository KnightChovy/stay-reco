import {
  applyDecorators,
  BadRequestException,
  CallHandler,
  createParamDecorator,
  ExecutionContext,
  Injectable,
  mixin,
  NestInterceptor,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBody, ApiConsumes, ApiExtension } from '@nestjs/swagger';
import { UPLOAD_RULES, z } from '@stayreco/shared';
import type { Request, Response } from 'express';
import multer from 'multer';
import { ErrorCode } from '../errors/error-code';
import { EXT } from '../swagger/api-docs.decorators';
import { zipProblem } from './zip-guard';

export type UploadKind = 'image' | 'document' | 'spreadsheet';

const XLSX =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Unpacked, an onboarding workbook is well under this; the limits refuse a "zip bomb" before it is inflated. */
const XLSX_LIMITS = { maxEntries: 200, maxUncompressedBytes: 30 * 1024 * 1024 };

// ApiBody's options are a union; the `schema` variant is the one used here.
type BodySchema = Extract<
  Parameters<typeof ApiBody>[0],
  { schema: unknown }
>['schema'];

const invalidFile = (message: string) =>
  new BadRequestException({ code: ErrorCode.UPLOAD_INVALID_FILE, message });

/**
 * The client's Content-Type and file name can be anything, so the type is read from the file's first bytes.
 * Only the formats in UPLOAD_RULES are recognized.
 */
export function sniffMimeType(file: Buffer): string | null {
  const ascii = (start: number, end: number) =>
    file.subarray(start, end).toString('ascii');
  if (file[0] === 0xff && file[1] === 0xd8 && file[2] === 0xff) {
    return 'image/jpeg';
  }
  if (file.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
    return 'image/png';
  }
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (ascii(0, 5) === '%PDF-') return 'application/pdf';
  // A ZIP archive whose entries include the workbook part: file names are stored uncompressed in the archive.
  if (
    ascii(0, 4) === 'PK\x03\x04' &&
    file.includes('[Content_Types].xml') &&
    file.includes('xl/workbook.xml')
  ) {
    return XLSX;
  }
  return null;
}

/**
 * Parses the multipart body into memory; any multer error (too large, too many files, unexpected field) is
 * UPLOAD_INVALID_FILE. With `maxFiles`, the files come in the repeated field `files` instead of `file`.
 */
function uploadInterceptor(kind: UploadKind, maxFiles?: number) {
  const upload = multer({
    limits: { fileSize: UPLOAD_RULES[kind].maxBytes, files: maxFiles ?? 1 },
    // Browsers send file names as UTF-8 ("Giấy phép.pdf"); multer reads them as latin1 by default.
    defParamCharset: 'utf8',
  });
  const parse = maxFiles
    ? upload.array('files', maxFiles)
    : upload.single('file');

  @Injectable()
  class UploadInterceptor implements NestInterceptor {
    async intercept(ctx: ExecutionContext, next: CallHandler) {
      const http = ctx.switchToHttp();
      await new Promise<void>((resolve, reject) =>
        parse(
          http.getRequest<Request>(),
          http.getResponse<Response>(),
          (err: unknown) =>
            err
              ? reject(
                  invalidFile(
                    err instanceof Error ? err.message : 'Invalid upload',
                  ),
                )
              : resolve(),
        ),
      );
      return next.handle();
    }
  }
  return mixin(UploadInterceptor);
}

/**
 * Accepts one multipart field `file`; the other fields go to `@Body()` and are described by `fields` (the shared
 * schema of that body). Read the file with `@UploadedFileOf(kind)`.
 */
export function UploadFile(kind: UploadKind, fields?: z.ZodObject) {
  const { mimeTypes, maxBytes } = UPLOAD_RULES[kind];
  const fieldProperties = fields
    ? (z.toJSONSchema(fields, { io: 'input' }) as { properties?: object })
        .properties
    : {};
  // Swagger cannot infer the file part, so the multipart body is described explicitly.
  const schema = {
    type: 'object',
    required: ['file'],
    properties: {
      file: {
        type: 'string',
        format: 'binary',
        description: `${mimeTypes.join(', ')}; at most ${maxBytes / 1024 / 1024} MB`,
      },
      ...fieldProperties,
    },
  } as BodySchema;
  return applyDecorators(
    ApiConsumes('multipart/form-data'),
    ApiBody({ schema }),
    ApiExtension(EXT.upload, true),
    UseInterceptors(uploadInterceptor(kind)),
  );
}

/** Throws unless the file's real type is allowed for `kind`; `name` tells which file when several were sent. */
function assertFileType(kind: UploadKind, file: Buffer, name?: string) {
  const allowed: readonly string[] = UPLOAD_RULES[kind].mimeTypes;
  const which = name ? `${name}: ` : '';
  const type = sniffMimeType(file);
  if (!type || !allowed.includes(type)) {
    throw invalidFile(`${which}allowed types: ${allowed.join(', ')}`);
  }
  if (type === XLSX) {
    const problem = zipProblem(file, XLSX_LIMITS);
    if (problem) throw invalidFile(`${which}unreadable workbook: ${problem}`);
  }
}

/** The uploaded file's bytes, after checking that it exists and that its real type is allowed for `kind`. */
export const UploadedFileOf = createParamDecorator(
  (kind: UploadKind, ctx: ExecutionContext): Buffer => {
    const { file } = ctx.switchToHttp().getRequest<Request>();
    if (!file) throw invalidFile('Missing file');
    assertFileType(kind, file.buffer);
    return file.buffer;
  },
);

/**
 * Accepts up to `maxFiles` files in the repeated multipart field `files`. Read them with `@UploadedFilesOf(kind)`.
 */
export function UploadFiles(kind: UploadKind, maxFiles: number) {
  const { mimeTypes, maxBytes } = UPLOAD_RULES[kind];
  const schema = {
    type: 'object',
    required: ['files'],
    properties: {
      files: {
        type: 'array',
        maxItems: maxFiles,
        items: { type: 'string', format: 'binary' },
        description: `1 to ${maxFiles} files; ${mimeTypes.join(', ')}; at most ${maxBytes / 1024 / 1024} MB each`,
      },
    },
  } as BodySchema;
  return applyDecorators(
    ApiConsumes('multipart/form-data'),
    ApiBody({ schema }),
    ApiExtension(EXT.upload, true),
    UseInterceptors(uploadInterceptor(kind, maxFiles)),
  );
}

export interface UploadedNamedFile {
  buffer: Buffer;
  /** As sent by the client: show it, never use it as a path. */
  name: string;
}

/** The uploaded files in the order sent, each checked like `UploadedFileOf`. */
export const UploadedFilesOf = createParamDecorator(
  (kind: UploadKind, ctx: ExecutionContext): UploadedNamedFile[] => {
    const { files } = ctx.switchToHttp().getRequest<Request>();
    const list = Array.isArray(files) ? files : [];
    if (!list.length) throw invalidFile('Missing files');
    return list.map((file) => {
      assertFileType(kind, file.buffer, file.originalname);
      return { buffer: file.buffer, name: file.originalname };
    });
  },
);
