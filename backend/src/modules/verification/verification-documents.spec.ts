import {
  guessDocumentType,
  isOwnVerificationFile,
} from './verification-documents';

const PARTNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const folder = (id: string) => `stayreco/verification/${id}`;

describe('isOwnVerificationFile', () => {
  it('accepts files uploaded by the partner', () => {
    for (const name of ['lco9biea6ypv52xplbbo.pdf', 'a_b-1.jpg', 'x.png']) {
      expect(isOwnVerificationFile(PARTNER, `${folder(PARTNER)}/${name}`)).toBe(
        true,
      );
    }
  });

  it("rejects other partners' files and crafted ids", () => {
    for (const fileId of [
      `${folder(OTHER)}/doc.pdf`,
      `${folder(PARTNER)}/../${OTHER}/doc.pdf`,
      `${folder(PARTNER)}/sub/doc.pdf`,
      `${folder(PARTNER)}/doc.exe`,
      `${folder(PARTNER)}/`,
      `${folder(PARTNER)}doc.pdf`,
      `x/${folder(PARTNER)}/doc.pdf`,
    ]) {
      expect(isOwnVerificationFile(PARTNER, fileId)).toBe(false);
    }
  });
});

describe('guessDocumentType', () => {
  it('reads the document type from Vietnamese and English file names, with or without accents', () => {
    const cases: [string, string][] = [
      ['Giấy phép kinh doanh.pdf', 'BUSINESS_LICENSE'],
      ['GiayPhepKinhDoanh_2026.pdf', 'BUSINESS_LICENSE'],
      ['giayphepkinhdoanh.jpg', 'BUSINESS_LICENSE'],
      ['ĐKKD-Riverside.png', 'BUSINESS_LICENSE'],
      ['business_license.pdf', 'BUSINESS_LICENSE'],
      ['Giấy chứng nhận thẩm duyệt PCCC.pdf', 'FIRE_SAFETY'],
      ['phong-chay-chua-chay.pdf', 'FIRE_SAFETY'],
      [
        'GCN đủ điều kiện về an ninh, trật tự để kinh doanh.pdf',
        'SECURITY_CERTIFICATE',
      ],
      ['ANTT.pdf', 'SECURITY_CERTIFICATE'],
      ['CCCD mặt trước.jpg', 'ID_CARD'],
      ['Quyết định công nhận hạng sao.pdf', 'OTHER'],
    ];
    for (const [name, type] of cases) {
      expect([name, guessDocumentType(name)]).toEqual([
        name,
        { documentType: type, guessed: true },
      ]);
    }
  });

  it('keeps a file whose name tells nothing as OTHER, not guessed', () => {
    for (const name of ['scan_001.pdf', 'restart.png', 'IMG_2026.jpg']) {
      expect(guessDocumentType(name)).toEqual({
        documentType: 'OTHER',
        guessed: false,
      });
    }
  });
});
