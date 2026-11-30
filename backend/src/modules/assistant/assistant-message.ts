import type {
  AssistantMessage,
  AssistantHotel,
  BookingProposal,
  CancellationProposal,
} from '@stayreco/shared';
import type { Prisma } from '../../generated/prisma/client';
import { stripInternalNotes } from './assistant-text';

/** What a stored message carries besides its text (`message.metadata`). */
export interface MessageMeta {
  hotels?: AssistantHotel[];
  proposal?: BookingProposal & { claimedAt?: string };
  cancellation?: CancellationProposal & { claimedAt?: string };
  /** Room types the tools looked at this turn: replayed to the model, not shown to the customer. */
  roomTypes?: { id: string; hotelName: string; name: string }[];
  suggestions?: string[];
  askTrip?: AssistantMessage['askTrip'];
  feedback?: AssistantMessage['feedback'];
  /** Knowledge the answer was written from (search_knowledge). */
  sources?: AssistantMessage['sources'];
  /** On a `STAFF` message: who wrote it. No column, since the conversation keeps only who holds it now. */
  staff?: { id: string; name: string };
  /** On the `SYSTEM` note of a hand-over: to which hotel, why, and who asked (the customer or the assistant). */
  handoff?: {
    hotelId: string;
    reason: string | null;
    by: 'CUSTOMER' | 'ASSISTANT';
  };
}

export function toMessage(m: {
  messageId: string;
  role: AssistantMessage['role'];
  content: string;
  metadata: Prisma.JsonValue;
  createdAt: Date;
}): AssistantMessage {
  const meta = (m.metadata ?? {}) as MessageMeta;
  let proposal: BookingProposal | null = null;
  if (meta.proposal) {
    // claimedAt is bookkeeping for the double-click guard, not part of the proposal.
    proposal = { ...meta.proposal };
    delete (proposal as MessageMeta['proposal'])!.claimedAt;
  }
  let cancellation: CancellationProposal | null = null;
  if (meta.cancellation) {
    cancellation = { ...meta.cancellation };
    delete (cancellation as MessageMeta['cancellation'])!.claimedAt;
  }
  return {
    id: m.messageId,
    role: m.role,
    // Answers stored before the notes were kept out of model turns may carry one: never shown.
    content: m.role === 'ASSISTANT' ? stripInternalNotes(m.content) : m.content,
    // Hotels stored before the styles were kept have none.
    hotels: (meta.hotels ?? []).map((h) => ({ ...h, styles: h.styles ?? [] })),
    proposal,
    cancellation,
    suggestions: meta.suggestions ?? [],
    askTrip: meta.askTrip ?? null,
    feedback: meta.feedback ?? null,
    author: m.role === 'STAFF' ? (meta.staff?.name ?? null) : null,
    sources: meta.sources ?? [],
    createdAt: m.createdAt.toISOString(),
  };
}
