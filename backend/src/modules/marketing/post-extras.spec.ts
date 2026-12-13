import { hashtagsSchema } from '@stayreco/shared';
import {
  assertStayRecoLink,
  cleanHashtags,
  cleanWrittenBody,
  composeText,
  withUtm,
} from './post-extras';

describe('post extras', () => {
  const SITE = 'https://stayreco.vn';

  it('lets through only a link to the StayReco site', () => {
    expect(() =>
      assertStayRecoLink(`${SITE}/hotels/h1/rooms/r1`, SITE),
    ).not.toThrow();
    expect(() => assertStayRecoLink(null, SITE)).not.toThrow();
    for (const link of [
      'https://example.com/hotels/h1',
      'https://stayreco.vn.evil.com/',
      'http://stayreco.vn/hotels/h1',
    ]) {
      expect(() => assertStayRecoLink(link, SITE)).toThrow();
    }
    // A local run serves the site over http, so http is fine there.
    expect(() =>
      assertStayRecoLink(
        'http://localhost:3001/hotels/h1',
        'http://localhost:3001',
      ),
    ).not.toThrow();
  });

  it('adds the tracking parameters, unless staff set their own', () => {
    expect(withUtm(`${SITE}/hotels/h1?ref=a`, 'FACEBOOK', 'c1')).toBe(
      `${SITE}/hotels/h1?ref=a&utm_source=facebook&utm_medium=social&utm_campaign=c1`,
    );
    const own = `${SITE}/hotels/h1?utm_source=zalo`;
    expect(withUtm(own, 'FACEBOOK', 'c1')).toBe(own);
  });

  it('closes the text with the link, then the hashtags the text does not have yet', () => {
    expect(
      composeText({
        title: null,
        body: 'Cuối tuần ở #DaNang',
        hashtags: ['#danang', '#StayReco'],
        link: `${SITE}/hotels/h1`,
      }),
    ).toBe(`Cuối tuần ở #DaNang\n\n${SITE}/hotels/h1\n#StayReco`);
    expect(composeText({ title: 'Chào', body: 'Thân', hashtags: [] })).toBe(
      'Chào\n\nThân',
    );
  });

  it('checks hashtags as one field, adding the "#" when it is missing', () => {
    expect(hashtagsSchema.parse(['ĐàNẵng', '#Stay_Reco'])).toEqual([
      '#ĐàNẵng',
      '#Stay_Reco',
    ]);
    const issues = (tags: string[]) =>
      hashtagsSchema.safeParse(tags).error?.issues.map((i) => i.message);
    expect(issues(Array.from({ length: 11 }, (_, i) => `#t${i}`))).toEqual([
      'at most 10 hashtags',
    ]);
    expect(issues(['#đà nẵng'])).toEqual([
      'a hashtag has letters, digits and _ only',
    ]);
    expect(issues(['#Hoi', '#hoi'])).toEqual(['a hashtag is repeated']);
    expect(issues([`#${'a'.repeat(50)}`])).toEqual([
      'a hashtag has at most 50 characters',
    ]);
  });

  it('makes what the model wrote into hashtags the API accepts, five at most', () => {
    expect(
      cleanHashtags([
        'Đà Nẵng',
        '#đà nẵng',
        '#StayReco!',
        '',
        '#a',
        '#b',
        '#c',
        '#d',
      ]),
    ).toEqual(['#ĐàNẵng', '#StayReco', '#a', '#b', '#c']);
  });

  it('takes links and a closing line of hashtags out of the text the model wrote', () => {
    expect(
      cleanWrittenBody(
        'Ghé chơi nhé: https://stayreco.vn/x\nHẹn gặp bạn.\n\n#DaNang #StayReco\n',
      ),
    ).toBe('Ghé chơi nhé:\nHẹn gặp bạn.');
  });
});
