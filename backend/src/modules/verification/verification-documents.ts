import { DocumentType } from '@stayreco/shared';

/**
 * Verification documents are uploaded before the request exists, so they are grouped by partner. When a request is
 * submitted, a `fileId` is accepted only if it lies in the submitting partner's folder.
 */
export const verificationFolder = (hotelPartnerId: string) =>
  `stayreco/verification/${hotelPartnerId}`;

/**
 * Exact shape produced by `StorageService.uploadPrivate`: `<folder>/<public id>.<format>`. A prefix check alone would
 * also accept crafted ids such as `<folder>/../<other partner>/x.pdf`.
 */
const FILE_NAME = /^[A-Za-z0-9_-]{1,100}\.(pdf|jpg|jpeg|png)$/;

export const isOwnVerificationFile = (
  hotelPartnerId: string,
  fileId: string,
) => {
  const folder = `${verificationFolder(hotelPartnerId)}/`;
  return (
    fileId.startsWith(folder) && FILE_NAME.test(fileId.slice(folder.length))
  );
};

/** Words a file name is searched for, without accents; the first type that matches wins. */
const NAME_HINTS: [DocumentType, string[]][] = [
  [DocumentType.FIRE_SAFETY, ['pccc', 'phong chay', 'chua chay', 'fire']],
  [
    DocumentType.SECURITY_CERTIFICATE,
    ['antt', 'an ninh', 'trat tu', 'security'],
  ],
  [
    DocumentType.ID_CARD,
    [
      'cccd',
      'cmnd',
      'can cuoc',
      'chung minh',
      'id card',
      'idcard',
      'passport',
      'ho chieu',
    ],
  ],
  // The star rating certificate: the wizard's "other" document.
  [DocumentType.OTHER, ['hang sao', 'xep hang', 'star', 'rating']],
  [
    DocumentType.BUSINESS_LICENSE,
    [
      'gpkd',
      'dkkd',
      'kinh doanh',
      'giay phep',
      'doanh nghiep',
      'business',
      'license',
      'licence',
    ],
  ],
];

const ABBREVIATIONS = new Set(['pccc', 'antt', 'cccd', 'cmnd', 'gpkd', 'dkkd']);

/** "GiấyPhép_Kinh-doanh (1).pdf" → " giay phep kinh doanh 1 ". */
const words = (fileName: string) =>
  ` ${fileName
    .replace(/\.[A-Za-z0-9]{1,5}$/, '')
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;

/**
 * The document type a file name suggests (decision I5); `guessed` is false when nothing matched and the file is kept
 * as `OTHER` for the partner to sort out.
 */
export function guessDocumentType(fileName: string): {
  documentType: DocumentType;
  guessed: boolean;
} {
  const text = words(fileName);
  const glued = text.replace(/ /g, '');
  // "giayphepkinhdoanh.pdf": Vietnamese phrases and the usual abbreviations are also found inside glued words; an
  // English word is not ("restart" is not "star").
  const found = (hint: string) =>
    text.includes(` ${hint} `) ||
    ((hint.includes(' ') || ABBREVIATIONS.has(hint)) &&
      glued.includes(hint.replace(/ /g, '')));
  for (const [documentType, hints] of NAME_HINTS) {
    if (hints.some(found)) {
      return { documentType, guessed: true };
    }
  }
  return { documentType: DocumentType.OTHER, guessed: false };
}
