/**
 * Demo prices: the seeds are written with real-world room prices (about 400,000 d to 20,000,000 d a night), and the
 * demo database shows them squeezed into 200,000–2,000,000 d, a range a guest at the demo reads as an ordinary
 * Vietnamese hotel price and a payment can still be tried with a modest real transfer.
 *
 * The squeeze is logarithmic, so the order is kept and a 5-star suite still costs several times a hostel bed:
 * 400,000 → 200,000, 20,000,000 → 2,000,000, and in between the same ratio of prices gives the same ratio of demo
 * prices (each doubling of the real price adds about 43%). Rounded to 10,000 d; real prices outside the range are
 * clamped to its ends.
 */
const REAL_LOW = 400_000;
const REAL_HIGH = 20_000_000;
const DEMO_LOW = 200_000;
const DEMO_HIGH = 2_000_000;

export function demoPrice(realPrice: number): number {
  const real = Math.min(REAL_HIGH, Math.max(REAL_LOW, realPrice));
  const share = Math.log(real / REAL_LOW) / Math.log(REAL_HIGH / REAL_LOW);
  const price = DEMO_LOW * (DEMO_HIGH / DEMO_LOW) ** share;
  return Math.round(price / 10_000) * 10_000;
}

/** A budget per night as the preferences screen saves it: the demo price of a real budget, rounded to 50,000 d. */
export function demoBudget(realBudget: number): number {
  return Math.round(demoPrice(realBudget) / 50_000) * 50_000;
}
