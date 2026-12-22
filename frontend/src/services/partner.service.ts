import { api } from "@/lib/axios";
import type {
  RejectRefundInput,
  ActionItemList,
  Amenity,
  AvailabilityDay,
  AvailabilityQuery,
  BedType,
  Booking,
  BookingSummary,
  CancelForNoRoomInput,
  CancellationPolicyInput,
  CheckInInput,
  CheckOutInput,
  RoomOptions,
  CheckOutQuote,
  CreateHotelInput,
  CreatePayoutInput,
  EvidenceLink,
  HotelBeneficiary,
  HotelLoyaltyProgram,
  HotelLoyaltyProgramInput,
  HotelPublication,
  Payout,
  PayoutStatus,
  WalletTransaction,
  WalletTxnType,
  CreatePricingRuleInput,
  CreatePromotionInput,
  CreateRoomsBulkInput,
  DraftDocuments,
  DraftDocumentUpload,
  HotelBookingsQuery,
  IssueVouchersInput,
  LateCheckoutPolicyInput,
  PricePreview,
  PricingRule,
  Promotion,
  PublishHotelInput,
  RejectChangeInput,
  UpdateAvailabilityInput,
  UpdatePricingRuleInput,
  UpdatePromotionInput,
  CreateRoomInput,
  CreateRoomTypeInput,
  Hotel,
  HotelImage,
  HotelImportResult,
  HotelRevenue,
  HotelRevenueLineQuery,
  RevenueLine,
  RevenueLineType,
  RevenueTotals,
  SettlementStatus,
  HotelStatsBreakdown,
  HotelStatsOverview,
  HotelStatsSeries,
  HotelSummary,
  HotelTodayStats,
  InvitationResult,
  InviteStaffInput,
  LockRoomInput,
  OccupancyForecast,
  PartnerPortfolio,
  Room,
  RoomConfigInput,
  RoomListQuery,
  RoomType,
  RoomTypeImage,
  StaffMember,
  StaffPermission,
  StatsGranularity,
  SubmitVerificationDraftInput,
  SubmitVerificationInput,
  UpdateDraftDocumentInput,
  UpdateHotelImageInput,
  UpdateHotelInput,
  UpdateRoomInput,
  UpdateRoomTypeImageInput,
  UpdateRoomTypeInput,
  UploadedDocument,
  VerificationDraft,
  VerificationFileLink,
  VerificationRequest,
  Voucher,
} from "@stayreco/shared";
import type { APIResponse, PageMeta } from "@/types/response.type";

const multipart = {
  headers: { "Content-Type": "multipart/form-data" },
  timeout: 60_000,
};

function fileForm(file: File, fields: Record<string, string | undefined> = {}) {
  const form = new FormData();
  form.append("file", file);
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) form.append(key, value);
  }
  return form;
}

// ── Catalog (public) ────────────────────────────────────────

export async function getAmenities() {
  const { data } = await api.get<APIResponse<Amenity[]>>("/amenities");
  return data.data;
}

export type CreateAmenityInput = { name: string; category: string };

/**
 * Proposed contract, not served by the backend yet: adds an amenity to the shared catalog. `category` is free text,
 * so a new value creates the group.
 */
export async function createAmenity(input: CreateAmenityInput) {
  const { data } = await api.post<APIResponse<Amenity>>("/amenities", input);
  return data.data;
}

export async function getBedTypes() {
  const { data } = await api.get<APIResponse<BedType[]>>("/bed-types");
  return data.data;
}

// ── Hotels ──────────────────────────────────────────────────

export async function getMyHotels() {
  const { data } = await api.get<APIResponse<HotelSummary[]>>("/me/hotels");
  return data.data;
}

export async function createHotel(input: CreateHotelInput) {
  const { data } = await api.post<APIResponse<Hotel>>("/hotels", input);
  return data.data;
}

export async function getHotel(hotelId: string) {
  const { data } = await api.get<APIResponse<Hotel>>(`/hotels/${hotelId}`);
  return data.data;
}

export async function updateHotel(hotelId: string, input: UpdateHotelInput) {
  const { data } = await api.patch<APIResponse<Hotel>>(
    `/hotels/${hotelId}`,
    input,
  );
  return data.data;
}

// Going on sale: owner only, and not while the partner is suspended (403 PARTNER_SUSPENDED, the read included).

/** Whether customers can find the hotel, the scheduled time, and what is still missing to go on sale. */
export async function getHotelPublication(hotelId: string) {
  const { data } = await api.get<APIResponse<HotelPublication>>(`/hotels/${hotelId}/publication`);
  return data.data;
}

/** `{ publishNow: true }` or `{ scheduledAt }`; scheduling again replaces the time. */
export async function publishHotel(hotelId: string, input: PublishHotelInput) {
  const { data } = await api.post<APIResponse<HotelPublication>>(`/hotels/${hotelId}/publish`, input);
  return data.data;
}

export async function cancelHotelSchedule(hotelId: string) {
  const { data } = await api.delete<APIResponse<HotelPublication>>(`/hotels/${hotelId}/publish`);
  return data.data;
}

/** Stops new bookings only; the ones already made stay. */
export async function unpublishHotel(hotelId: string) {
  const { data } = await api.post<APIResponse<HotelPublication>>(`/hotels/${hotelId}/unpublish`);
  return data.data;
}

/** Replaces the whole amenity list. */
export async function setHotelAmenities(hotelId: string, amenityIds: string[]) {
  const { data } = await api.put<APIResponse<Hotel>>(
    `/hotels/${hotelId}/amenities`,
    { amenityIds },
  );
  return data.data;
}

/** Replaces every policy; keys not sent are removed. */
export async function setHotelPolicies(
  hotelId: string,
  policies: Record<string, string>,
) {
  const { data } = await api.put<APIResponse<Hotel>>(
    `/hotels/${hotelId}/policies`,
    { policies },
  );
  return data.data;
}

export async function setRoomConfig(hotelId: string, input: RoomConfigInput) {
  const { data } = await api.put<APIResponse<Hotel>>(
    `/hotels/${hotelId}/room-config`,
    input,
  );
  return data.data;
}

export async function uploadHotelImage(
  hotelId: string,
  file: File,
  options: { caption?: string; isCover?: boolean } = {},
) {
  const form = fileForm(file, {
    caption: options.caption || undefined,
    isCover: options.isCover ? "true" : undefined,
  });
  const { data } = await api.post<APIResponse<HotelImage>>(
    `/hotels/${hotelId}/images`,
    form,
    multipart,
  );
  return data.data;
}

export async function updateHotelImage(
  imageId: string,
  input: UpdateHotelImageInput,
) {
  const { data } = await api.patch<APIResponse<HotelImage>>(
    `/hotel-images/${imageId}`,
    input,
  );
  return data.data;
}

export async function deleteHotelImage(imageId: string) {
  await api.delete(`/hotel-images/${imageId}`);
}

// ── Room types ──────────────────────────────────────────────

export async function getRoomTypes(hotelId: string) {
  const { data } = await api.get<APIResponse<RoomType[]>>(
    `/hotels/${hotelId}/room-types`,
  );
  return data.data;
}

export async function createRoomType(
  hotelId: string,
  input: CreateRoomTypeInput,
) {
  const { data } = await api.post<APIResponse<RoomType>>(
    `/hotels/${hotelId}/room-types`,
    input,
  );
  return data.data;
}

export async function updateRoomType(
  roomTypeId: string,
  input: UpdateRoomTypeInput,
) {
  const { data } = await api.patch<APIResponse<RoomType>>(
    `/room-types/${roomTypeId}`,
    input,
  );
  return data.data;
}

export async function deleteRoomType(roomTypeId: string) {
  await api.delete(`/room-types/${roomTypeId}`);
}

export async function uploadRoomTypeImage(
  roomTypeId: string,
  file: File,
  caption?: string,
) {
  const form = fileForm(file, { caption: caption || undefined });
  const { data } = await api.post<APIResponse<RoomTypeImage>>(
    `/room-types/${roomTypeId}/images`,
    form,
    multipart,
  );
  return data.data;
}

export async function updateRoomTypeImage(
  imageId: string,
  input: UpdateRoomTypeImageInput,
) {
  const { data } = await api.patch<APIResponse<RoomTypeImage>>(
    `/room-type-images/${imageId}`,
    input,
  );
  return data.data;
}

export async function deleteRoomTypeImage(imageId: string) {
  await api.delete(`/room-type-images/${imageId}`);
}

// ── Rooms ───────────────────────────────────────────────────

export type RoomListParams = Partial<RoomListQuery>;

export async function getRooms(hotelId: string, params: RoomListParams) {
  const { data } = await api.get<APIResponse<Room[]>>(
    `/hotels/${hotelId}/rooms`,
    { params },
  );
  return { rooms: data.data, meta: data.meta as PageMeta };
}

export async function createRoom(hotelId: string, input: CreateRoomInput) {
  const { data } = await api.post<APIResponse<Room>>(
    `/hotels/${hotelId}/rooms`,
    input,
  );
  return data.data;
}

/**
 * Many rooms of one room type at once (`rooms`: "101-120, 125", see `expandRoomNumbers`). All of them or none; answers
 * the rooms created, in room-number order.
 */
export async function createRooms(hotelId: string, input: CreateRoomsBulkInput) {
  const { data } = await api.post<APIResponse<Room[]>>(
    `/hotels/${hotelId}/rooms/bulk`,
    input,
  );
  return data.data;
}

export async function updateRoom(roomId: string, input: UpdateRoomInput) {
  const { data } = await api.patch<APIResponse<Room>>(
    `/rooms/${roomId}`,
    input,
  );
  return data.data;
}

/** `force: true` locks even when booked guests have no other room (after ROOM_LOCK_SHORTAGE); not in `LockRoomInput` yet. */
export async function lockRoom(
  roomId: string,
  input: LockRoomInput & { force?: boolean },
) {
  const { data } = await api.post<APIResponse<Room>>(
    `/rooms/${roomId}/lock`,
    input,
  );
  return data.data;
}

export async function unlockRoom(roomId: string) {
  const { data } = await api.post<APIResponse<Room>>(`/rooms/${roomId}/unlock`);
  return data.data;
}

// ── Staff ───────────────────────────────────────────────────

export async function getHotelStaff(hotelId: string) {
  const { data } = await api.get<APIResponse<StaffMember[]>>(
    `/hotels/${hotelId}/staff`,
  );
  return data.data;
}

export async function inviteStaff(input: InviteStaffInput) {
  const { data } = await api.post<APIResponse<InvitationResult>>(
    "/auth/invitations/staff",
    input,
  );
  return data.data;
}

/** Replaces the whole list; an empty list makes the staff member read-only. */
export async function setStaffPermissions(
  staffId: string,
  permissions: StaffPermission[],
) {
  const { data } = await api.patch<APIResponse<StaffMember>>(
    `/hotel-staff/${staffId}/permissions`,
    { permissions },
  );
  return data.data;
}

export async function deactivateStaff(staffId: string) {
  const { data } = await api.post<APIResponse<StaffMember>>(
    `/hotel-staff/${staffId}/deactivate`,
  );
  return data.data;
}

export async function activateStaff(staffId: string) {
  const { data } = await api.post<APIResponse<StaffMember>>(
    `/hotel-staff/${staffId}/activate`,
  );
  return data.data;
}

/** Cancels a pending invitation (only while INVITED). */
export async function cancelStaffInvitation(staffId: string) {
  await api.delete(`/hotel-staff/${staffId}`);
}

// ── Import from Excel (docs/api/partner.md "Import from Excel") ──

/** The onboarding workbook (the body is the file). `example` fills it with a sample hotel. */
export async function downloadHotelImportTemplate(example = false) {
  const response = await api.get<Blob>("/hotels/import/template", {
    params: { example: String(example) },
    responseType: "blob",
    timeout: 60_000,
  });
  return {
    file: response.data,
    fileName:
      attachmentName(response.headers["content-disposition"]) ??
      (example ? "StayReco_hotel_import_example.xlsx" : "StayReco_hotel_import.xlsx"),
  };
}

/**
 * Checks (`dryRun`) or imports the workbook: without `hotelId` it creates a DRAFT hotel, with one it replaces that
 * DRAFT hotel's details, rooms and verification draft. A problem in any sheet is a 400 VALIDATION_ERROR whose
 * `details[].field` is `<sheet>!<cell>`.
 */
export async function importHotelWorkbook(
  file: File,
  { dryRun, hotelId }: { dryRun: boolean; hotelId?: string },
) {
  const { data } = await api.post<APIResponse<HotelImportResult>>(
    hotelId ? `/hotels/${hotelId}/import` : "/hotels/import",
    fileForm(file),
    { ...multipart, params: { dryRun: String(dryRun) } },
  );
  return data.data;
}

/** What the workbook's verification sheet gave, to prefill the wizard; `updatedAt` is null when nothing was imported. */
export async function getVerificationDraft(hotelId: string) {
  const { data } = await api.get<APIResponse<VerificationDraft>>(
    `/hotels/${hotelId}/verification-draft`,
  );
  return data.data;
}

/**
 * Adds documents to the draft, several at once (repeated `files` field). The type of each is guessed from its name;
 * `uploaded[i].guessed === false` means it was kept as OTHER and the partner should pick the type.
 */
export async function uploadDraftDocuments(hotelId: string, files: File[]) {
  const form = new FormData();
  for (const file of files) form.append("files", file);
  const { data } = await api.post<APIResponse<DraftDocumentUpload>>(
    `/hotels/${hotelId}/verification-draft/documents`,
    form,
    { ...multipart, timeout: 120_000 },
  );
  return data.data;
}

/** Corrects a guessed type; the draft's file already of that type (unless OTHER) is dropped. */
export async function changeDraftDocumentType(
  hotelId: string,
  documentId: string,
  input: UpdateDraftDocumentInput,
) {
  const { data } = await api.patch<APIResponse<DraftDocuments>>(
    `/hotels/${hotelId}/verification-draft/documents/${documentId}`,
    input,
  );
  return data.data;
}

export async function removeDraftDocument(hotelId: string, documentId: string) {
  const { data } = await api.delete<APIResponse<DraftDocuments>>(
    `/hotels/${hotelId}/verification-draft/documents/${documentId}`,
  );
  return data.data;
}

/** Sends the draft for review, like the wizard's request; the hotel becomes PENDING_VERIFICATION, the draft is cleared. */
export async function submitVerificationDraft(hotelId: string) {
  const { data } = await api.post<APIResponse<VerificationRequest>>(
    `/hotels/${hotelId}/verification-draft/submit`,
    { commitment: true } satisfies SubmitVerificationDraftInput,
  );
  return data.data;
}

// ── Verification ────────────────────────────────────────────

export async function uploadVerificationDocument(file: File) {
  const { data } = await api.post<APIResponse<UploadedDocument>>(
    "/uploads/verification-documents",
    fileForm(file),
    multipart,
  );
  return data.data;
}

export async function submitVerification(
  hotelId: string,
  input: SubmitVerificationInput,
) {
  const { data } = await api.post<APIResponse<VerificationRequest>>(
    `/hotels/${hotelId}/verification-requests`,
    input,
  );
  return data.data;
}

/** Newest first; account and ID numbers are masked. */
export async function getVerificationRequests(hotelId: string) {
  const { data } = await api.get<APIResponse<VerificationRequest[]>>(
    `/hotels/${hotelId}/verification-requests`,
  );
  return data.data;
}

/** Full request: unlike the history, account and ID numbers are not masked. */
export async function getVerificationRequest(requestId: string) {
  const { data } = await api.get<APIResponse<VerificationRequest>>(
    `/verification-requests/${requestId}`,
  );
  return data.data;
}

/** A signed link valid for 5 minutes; ask for a new one every time. */
export async function getVerificationDocumentLink(documentId: string) {
  const { data } = await api.get<APIResponse<VerificationFileLink>>(
    `/verification-documents/${documentId}/file`,
  );
  return data.data;
}

// ── Cancellation policy ─────────────────────────────────────

/** Fixed on each booking when it is made: a change never affects existing bookings. */
export async function setCancellationPolicy(
  hotelId: string,
  input: CancellationPolicyInput,
) {
  const { data } = await api.patch<APIResponse<Hotel>>(
    `/hotels/${hotelId}/cancellation-policy`,
    input,
  );
  return data.data;
}

// ── Late check-out policy ───────────────────────────────────

export async function setLateCheckoutPolicy(
  hotelId: string,
  input: LateCheckoutPolicyInput,
) {
  const { data } = await api.patch<APIResponse<Hotel>>(
    `/hotels/${hotelId}/late-checkout-policy`,
    input,
  );
  return data.data;
}

export async function removeLateCheckoutPolicy(hotelId: string) {
  const { data } = await api.delete<APIResponse<Hotel>>(
    `/hotels/${hotelId}/late-checkout-policy`,
  );
  return data.data;
}

// ── Promotions (docs/api/promotions.md) ─────────────────────

export type PromotionListParams = { active?: boolean; page?: number; pageSize?: number };

export async function getPromotions(hotelId: string, params: PromotionListParams) {
  const { data } = await api.get<APIResponse<Promotion[]>>(`/hotels/${hotelId}/promotions`, { params });
  return { promotions: data.data, meta: data.meta as PageMeta };
}

export async function createPromotion(hotelId: string, input: CreatePromotionInput) {
  const { data } = await api.post<APIResponse<Promotion>>(`/hotels/${hotelId}/promotions`, input);
  return data.data;
}

export async function updatePromotion(promotionId: string, input: UpdatePromotionInput) {
  const { data } = await api.patch<APIResponse<Promotion>>(`/promotions/${promotionId}`, input);
  return data.data;
}

export async function deactivatePromotion(promotionId: string) {
  const { data } = await api.delete<APIResponse<Promotion>>(`/promotions/${promotionId}`);
  return data.data;
}

/**
 * Hands personal codes out under the campaign terms. With `audience: "PAST_GUESTS"` the server picks every guest who
 * completed a stay at the hotel and holds no code of this campaign yet; an empty list back means they all have one.
 * The campaign then applies only through codes (`requiresCode`).
 */
export async function issueVouchers(promotionId: string, input: IssueVouchersInput) {
  const { data } = await api.post<APIResponse<Voucher[]>>(`/promotions/${promotionId}/vouchers`, input);
  return data.data;
}

// ── Loyalty program (docs/api/loyalty.md) ───────────────────

export async function getLoyaltyProgram(hotelId: string) {
  const { data } = await api.get<APIResponse<HotelLoyaltyProgram>>(`/hotels/${hotelId}/loyalty-program`);
  return data.data;
}

export async function setLoyaltyProgram(hotelId: string, input: HotelLoyaltyProgramInput) {
  const { data } = await api.put<APIResponse<HotelLoyaltyProgram>>(`/hotels/${hotelId}/loyalty-program`, input);
  return data.data;
}

// ── Wallet and payouts (docs/api/partner.md) ────────────────

export type WalletTransactionParams = {
  type?: WalletTxnType[];
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
};

export async function getWalletTransactions(hotelId: string, params: WalletTransactionParams) {
  const { data } = await api.get<APIResponse<WalletTransaction[]>>(`/hotels/${hotelId}/wallet/transactions`, {
    params,
    paramsSerializer: { indexes: null },
  });
  return { transactions: data.data, meta: data.meta as PageMeta };
}

export async function getBeneficiary(hotelId: string) {
  const { data } = await api.get<APIResponse<HotelBeneficiary>>(`/hotels/${hotelId}/beneficiary`);
  return data.data;
}

export type PayoutListParams = { status?: PayoutStatus[]; page?: number; pageSize?: number };

export async function getPayouts(hotelId: string, params: PayoutListParams) {
  const { data } = await api.get<APIResponse<Payout[]>>(`/hotels/${hotelId}/payouts`, {
    params,
    paramsSerializer: { indexes: null },
  });
  return { payouts: data.data, meta: data.meta as PageMeta };
}

export async function createPayout(hotelId: string, input: CreatePayoutInput) {
  const { data } = await api.post<APIResponse<Payout>>(`/hotels/${hotelId}/payouts`, input);
  return data.data;
}

export async function cancelPayout(hotelId: string, payoutId: string) {
  const { data } = await api.post<APIResponse<Payout>>(`/hotels/${hotelId}/payouts/${payoutId}/cancel`);
  return data.data;
}

/** A 5-minute link to the transfer receipt the manager attached to a paid withdrawal (`hasReceipt`). */
export async function getPayoutReceiptLink(hotelId: string, payoutId: string) {
  const { data } = await api.get<APIResponse<EvidenceLink>>(`/hotels/${hotelId}/payouts/${payoutId}/receipt`);
  return data.data;
}

// ── Revenue statement (docs/api/partner-dashboard.md §4.9) ──

export type HotelRevenueParams = StatsRangeParams & { granularity?: StatsGranularity };

/** Owner only. Each booking recognised once, in full, when its outcome is known; amounts include VAT. */
export async function getHotelRevenue(hotelId: string, params: HotelRevenueParams) {
  const { data } = await api.get<APIResponse<HotelRevenue>>(`/hotels/${hotelId}/revenue`, { params });
  return data.data;
}

export type RevenueLineParams = Partial<Omit<HotelRevenueLineQuery, "recognitionType" | "settlement">> & {
  recognitionType?: RevenueLineType[];
  settlement?: SettlementStatus[];
};

/** One line per recognised booking or adjustment (or per upcoming booking); `totals` sums every matching line. */
export async function getRevenueLines(hotelId: string, params: RevenueLineParams) {
  const { data } = await api.get<APIResponse<RevenueLine[]>>(`/hotels/${hotelId}/revenue/bookings`, {
    params,
    paramsSerializer: { indexes: null },
  });
  const meta = data.meta as PageMeta & { totals: RevenueTotals };
  return { lines: data.data, meta };
}

// ── Pricing rules ───────────────────────────────────────────

/** Highest priority first. */
export async function getPricingRules(hotelId: string, roomTypeId?: string) {
  const { data } = await api.get<APIResponse<PricingRule[]>>(
    `/hotels/${hotelId}/pricing-rules`,
    {
      params: { roomTypeId },
    },
  );
  return data.data;
}

export async function createPricingRule(
  hotelId: string,
  input: CreatePricingRuleInput,
) {
  const { data } = await api.post<APIResponse<PricingRule>>(
    `/hotels/${hotelId}/pricing-rules`,
    input,
  );
  return data.data;
}

export async function updatePricingRule(
  ruleId: string,
  input: UpdatePricingRuleInput,
) {
  const { data } = await api.patch<APIResponse<PricingRule>>(
    `/pricing-rules/${ruleId}`,
    input,
  );
  return data.data;
}

export async function deletePricingRule(ruleId: string) {
  await api.delete(`/pricing-rules/${ruleId}`);
}

/** Price of one night; `date` is treated as the check-in date and `bookedOn` defaults to today. */
export async function getPricePreview(
  roomTypeId: string,
  params: { date: string; bookedOn?: string },
) {
  const { data } = await api.get<APIResponse<PricePreview>>(
    `/room-types/${roomTypeId}/price-preview`,
    { params },
  );
  return data.data;
}

// ── Availability calendar ──────────────────────────────────

/** One entry per room type and date; at most 62 days per request. */
export async function getAvailability(
  hotelId: string,
  params: AvailabilityQuery,
) {
  const { data } = await api.get<APIResponse<AvailabilityDay[]>>(
    `/hotels/${hotelId}/availability`,
    { params },
  );
  return data.data;
}

/** Keeps `onSale` rooms sellable on each day of the range; booked and held nights are never touched. */
export async function updateAvailability(
  hotelId: string,
  input: UpdateAvailabilityInput,
) {
  const { data } = await api.patch<APIResponse<AvailabilityDay[]>>(
    `/hotels/${hotelId}/availability`,
    input,
  );
  return data.data;
}

// ── Bookings and refunds ────────────────────────────────────

export type HotelBookingsParams = Partial<HotelBookingsQuery>;

export async function getHotelBookings(
  hotelId: string,
  params: HotelBookingsParams,
) {
  const { data } = await api.get<APIResponse<BookingSummary[]>>(
    `/hotels/${hotelId}/bookings`,
    {
      params,
      // Repeated filters are sent as `status=a&status=b`, not `status[]=` (api-guide §5).
      paramsSerializer: { indexes: null },
    },
  );
  return { bookings: data.data, meta: data.meta as PageMeta };
}

export async function getBooking(bookingId: string) {
  const { data } = await api.get<APIResponse<Booking>>(
    `/bookings/${bookingId}`,
  );
  return data.data;
}

/** The booking becomes CANCELLED and the refund moves to the customer's wallet. Allowed while suspended. */
export async function approveRefund(bookingId: string) {
  const { data } = await api.post<APIResponse<Booking>>(
    `/bookings/${bookingId}/approve-refund`,
  );
  return data.data;
}

/** Only for the BR-20 reasons; the reason is emailed to the customer. */
export async function rejectRefund(bookingId: string, input: RejectRefundInput) {
  const { data } = await api.post<APIResponse<Booking>>(
    `/bookings/${bookingId}/reject-refund`,
    input,
  );
  return data.data;
}

/** The hotel has no room for the guest: everything paid goes back to the customer's wallet. Allowed while suspended. */
export async function cancelForNoRoom(bookingId: string, input: CancelForNoRoomInput) {
  const { data } = await api.post<APIResponse<Booking>>(`/bookings/${bookingId}/cancel-for-no-room`, input);
  return data.data;
}

// ── Front desk and change requests (the owner may do them too) ──

/** UC39: what checking out now means (early check-out, late fee to collect at the desk, amount paid). */
export async function getCheckOutQuote(bookingId: string) {
  const { data } = await api.get<APIResponse<CheckOutQuote>>(`/bookings/${bookingId}/check-out-quote`);
  return data.data;
}

/** UC39: CHECKED_IN → COMPLETED, rooms to CLEANING. Without `lateFee` the fee of the hotel policy is recorded. */
export async function checkOutBooking(bookingId: string, input: CheckOutInput = {}) {
  const { data } = await api.post<APIResponse<Booking>>(`/bookings/${bookingId}/check-out`, input);
  return data.data;
}

export async function getRoomOptions(bookingId: string) {
  const { data } = await api.get<APIResponse<RoomOptions>>(`/bookings/${bookingId}/room-options`);
  return data.data;
}

export async function checkInBooking(bookingId: string, input: CheckInInput = {}) {
  const { data } = await api.post<APIResponse<Booking>>(`/bookings/${bookingId}/check-in`, input);
  return data.data;
}

export async function markNoShow(bookingId: string) {
  const { data } = await api.post<APIResponse<Booking>>(`/bookings/${bookingId}/no-show`);
  return data.data;
}

/** UC43: the booking takes the guest details the customer asked for. */
export async function acceptBookingChange(bookingId: string) {
  const { data } = await api.post<APIResponse<Booking>>(`/bookings/${bookingId}/accept-change`);
  return data.data;
}

/** UC43: the booking keeps its details; the reason is emailed to the customer. */
export async function rejectBookingChange(bookingId: string, input: RejectChangeInput) {
  const { data } = await api.post<APIResponse<Booking>>(`/bookings/${bookingId}/reject-change`, input);
  return data.data;
}

// ── Dashboard (docs/api/partner-dashboard.md) ───────────────

/** `from` and `to` together, or neither for the month to date. */
export type StatsRangeParams = { from?: string; to?: string };
export type StatsSeriesParams = StatsRangeParams & {
  granularity?: StatsGranularity;
};

/** At most one item per type; staff only get the types of their permission groups. */
export async function getActionItems(hotelId: string) {
  const { data } = await api.get<APIResponse<ActionItemList>>(
    `/hotels/${hotelId}/action-items`,
  );
  return data.data;
}

export async function getTodayStats(hotelId: string, arrivalsLimit?: number) {
  const { data } = await api.get<APIResponse<HotelTodayStats>>(
    `/hotels/${hotelId}/stats/today`,
    {
      params: { arrivalsLimit },
    },
  );
  return data.data;
}

export async function getStatsOverview(
  hotelId: string,
  params: StatsRangeParams,
) {
  const { data } = await api.get<APIResponse<HotelStatsOverview>>(
    `/hotels/${hotelId}/stats/overview`,
    { params },
  );
  return data.data;
}

/** Owner only. Without `granularity`: `day` up to 31 days, `week` up to 92, otherwise `month`. */
export async function getStatsSeries(
  hotelId: string,
  params: StatsSeriesParams,
) {
  const { data } = await api.get<APIResponse<HotelStatsSeries>>(
    `/hotels/${hotelId}/stats/series`,
    { params },
  );
  return data.data;
}

export async function getStatsBreakdown(hotelId: string, params: StatsRangeParams) {
  const { data } = await api.get<APIResponse<HotelStatsBreakdown>>(`/hotels/${hotelId}/stats/breakdown`, { params });
  return data.data;
}

export async function getPortfolioStats(params: StatsRangeParams) {
  const { data } = await api.get<APIResponse<PartnerPortfolio>>("/me/hotels/stats", { params });
  return data.data;
}

/** `filename="..."` of a Content-Disposition header, when the browser lets us read it. */
function attachmentName(disposition: unknown) {
  if (typeof disposition !== "string") return undefined;
  return /filename="?([^";]+)"?/i.exec(disposition)?.[1];
}

/**
 * Owner only. The dashboard of the period as an .xlsx workbook (the body is the file, not the envelope). `fileName` is
 * the server's name when the Content-Disposition header is exposed to this origin.
 */
export async function exportStats(hotelId: string, params: StatsRangeParams) {
  const response = await api.get<Blob>(`/hotels/${hotelId}/stats/export`, {
    params,
    responseType: "blob",
    // Builds several sheets from the whole period, so it can take longer than a JSON read.
    timeout: 60_000,
  });
  return {
    file: response.data,
    fileName: attachmentName(response.headers["content-disposition"]),
  };
}

export async function getOccupancyForecast(hotelId: string, days?: number) {
  const { data } = await api.get<APIResponse<OccupancyForecast>>(
    `/hotels/${hotelId}/stats/occupancy-forecast`,
    {
      params: { days },
    },
  );
  return data.data;
}
