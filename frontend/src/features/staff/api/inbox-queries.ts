"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as inboxService from "@/services/inbox.service";
import type { InboxListParams } from "@/services/inbox.service";

/** How often the inbox and an open conversation are read again: no websocket (decision C7). */
export const INBOX_POLL_MS = 5_000;

export const inboxKeys = {
  all: ["inbox"] as const,
  list: (hotelId: string, params: InboxListParams) => [...inboxKeys.all, "list", hotelId, params] as const,
  conversation: (hotelId: string, conversationId: string) =>
    [...inboxKeys.all, "conversation", hotelId, conversationId] as const,
};

export function useInbox(hotelId: string | undefined, params: InboxListParams) {
  return useQuery({
    queryKey: inboxKeys.list(hotelId ?? "", params),
    queryFn: () => inboxService.getInbox(hotelId!, params),
    enabled: Boolean(hotelId),
    refetchInterval: INBOX_POLL_MS,
    placeholderData: keepPreviousData,
  });
}

/** The number waiting for someone to take them: the sidebar badge. */
export function useWaitingCount(hotelId: string | undefined) {
  return useQuery({
    queryKey: inboxKeys.list(hotelId ?? "", { tab: "waiting", pageSize: 1 }),
    queryFn: () => inboxService.getInbox(hotelId!, { tab: "waiting", pageSize: 1 }),
    enabled: Boolean(hotelId),
    refetchInterval: INBOX_POLL_MS * 6,
    select: (data) => data.meta.total,
    // A staff member without CUSTOMER_CARE gets 403: no badge, no retries.
    retry: false,
  });
}

export function useInboxConversation(hotelId: string | undefined, conversationId: string | undefined) {
  return useQuery({
    queryKey: inboxKeys.conversation(hotelId ?? "", conversationId ?? ""),
    queryFn: () => inboxService.getInboxConversation(hotelId!, conversationId!),
    enabled: Boolean(hotelId && conversationId),
    refetchInterval: INBOX_POLL_MS,
  });
}

type Action = "take-over" | "release" | "close";

const ACTIONS: Record<Action, typeof inboxService.takeOverConversation> = {
  "take-over": inboxService.takeOverConversation,
  release: inboxService.releaseConversation,
  close: inboxService.closeConversation,
};

/** Take, give back to the assistant, or close; the list and the conversation are read again after. */
export function useInboxAction(hotelId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ action, conversationId }: { action: Action; conversationId: string }) =>
      ACTIONS[action](hotelId!, conversationId),
    onSettled: () => queryClient.invalidateQueries({ queryKey: inboxKeys.all }),
  });
}

export function useReplyToConversation(hotelId: string | undefined, conversationId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (content: string) => inboxService.replyToConversation(hotelId!, conversationId!, content),
    onSettled: () => queryClient.invalidateQueries({ queryKey: inboxKeys.all }),
  });
}
