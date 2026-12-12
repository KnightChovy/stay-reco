import { BadRequestException, Injectable } from '@nestjs/common';
import {
  ErrorCode,
  requiredPreferenceAnswers,
  type Preferences,
  type UpdatePreferencesInput,
} from '@stayreco/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { ModelRefreshService } from '../recommendations/model-refresh.service';

/**
 * The keys of the three required answers and of the price range (plan "Sở thích du lịch và gợi ý", Q1/Q3). A request
 * touching any of them is checked: once applied, the destinations, who they travel with (or, from an older client, the
 * travel styles) and the top of the range are all
 * set or all absent, and the bottom of the range sits below its top. Other keys are left to the screens.
 */
const ANSWER_KEYS = [
  'preferredCities',
  'favouriteCity',
  'travelStyles',
  'travelParty',
  'budgetPerNight',
  'budgetMin',
];

const listLength = (value: string | undefined) =>
  (value ?? '').split(',').filter((part) => part.trim()).length;
const amountOf = (value: string | undefined) => {
  const n = Number(value);
  return value && Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * The key-value preferences of `customer_preference`: what a customer likes, kept for the screens that ask and for
 * the recommender of [phase 5] to read. The backend does not interpret the keys, so a new preference needs no
 * migration and no backend change; the FE and the recommender agree on their names.
 */
/**
 * When the customer last saved their preferences, kept as a row of its own. Clearing every answer deletes the rows
 * whose time said the model's list was out of date; this one stays, so the recommendations still know the list is
 * stale and that a rescoring is on its way. Never returned by `get`.
 */
export const CHANGED_AT_KEY = 'preferencesChangedAt';

@Injectable()
export class PreferencesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly model: ModelRefreshService,
  ) {}

  async get(customerId: string): Promise<Preferences> {
    const rows = await this.prisma.customerPreference.findMany({
      where: { customerId },
      orderBy: { preferenceKey: 'asc' },
    });
    return {
      preferences: Object.fromEntries(
        rows
          .filter((r) => r.preferenceKey !== CHANGED_AT_KEY)
          .map((r) => [r.preferenceKey, r.preferenceValue]),
      ),
    };
  }

  /**
   * Writes the keys it is given, removes the ones set to null and leaves the rest alone, so a screen can save the
   * one field it owns without reading the others first. One transaction, so a half-written set cannot be read.
   */
  async update(
    customerId: string,
    input: UpdatePreferencesInput,
  ): Promise<Preferences> {
    const entries = Object.entries(input.preferences);
    await this.prisma.$transaction(async (tx) => {
      if (entries.some(([key]) => ANSWER_KEYS.includes(key))) {
        const stored = await tx.customerPreference.findMany({
          where: { customerId, preferenceKey: { in: ANSWER_KEYS } },
          select: { preferenceKey: true, preferenceValue: true },
        });
        assertWholeAnswers({
          ...Object.fromEntries(
            stored.map((r) => [r.preferenceKey, r.preferenceValue]),
          ),
          ...input.preferences,
        });
      }
      const removed = entries
        .filter(([, value]) => value === null)
        .map(([key]) => key);
      if (removed.length) {
        await tx.customerPreference.deleteMany({
          where: { customerId, preferenceKey: { in: removed } },
        });
      }
      for (const [key, value] of [
        ...entries,
        [CHANGED_AT_KEY, new Date().toISOString()] as const,
      ]) {
        if (value === null) continue;
        // `customer_preference` has no unique key on (customer, key), so the write is a delete-then-insert.
        await tx.customerPreference.deleteMany({
          where: { customerId, preferenceKey: key },
        });
        await tx.customerPreference.create({
          data: { customerId, preferenceKey: key, preferenceValue: value },
        });
      }
    });
    // The recommender reads these keys: the model's list follows them in seconds rather than at the nightly run.
    this.model.refresh(customerId);
    return this.get(customerId);
  }
}

/**
 * The preferences as they would be once saved: refused unless the three required answers are all there or all gone,
 * with a bottom of the price range below its top. `details` names each field the screen should point at.
 */
function assertWholeAnswers(after: Record<string, string | null | undefined>) {
  const value = (key: string) => after[key] ?? undefined;
  const cities =
    listLength(value('preferredCities')) || listLength(value('favouriteCity'));
  const top = amountOf(value('budgetPerNight'));
  const bottom = amountOf(value('budgetMin'));
  const missing = requiredPreferenceAnswers({
    cities,
    travelParty: Boolean(value('travelParty')),
    travelStyles: listLength(value('travelStyles')),
    budgetPerNight: top !== null,
  });
  const problems: { field: string; message: string }[] =
    missing.length > 0 && missing.length < 3
      ? missing.map((field) => ({
          field: `preferences.${field === 'cities' ? 'preferredCities' : field}`,
          message: 'required with the other travel preferences',
        }))
      : [];
  if (bottom !== null && (top === null || bottom >= top)) {
    problems.push({
      field: 'preferences.budgetMin',
      message: 'must be below budgetPerNight',
    });
  }
  if (problems.length) {
    throw new BadRequestException({
      code: ErrorCode.VALIDATION_ERROR,
      message: 'Validation failed',
      details: problems,
    });
  }
}
