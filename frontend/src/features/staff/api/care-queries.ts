"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AlertListQuery, InboxConversation, InboxFilter } from "@stayreco/shared";
import * as careService from "@/services/care.service";

/** The hotel inbox (3.8.1) and alerts (3.8.4) of the staff portal. */
export const careKeys = {
  all: ["care"] as const,
  inbox: (hotelId: string, filter: InboxFilter) => [...careKeys.all, "inbox", hotelId, filter] as const,
  inboxCount: (hotelId: string) => [...careKeys.all, "inbox-count", hotelId] as const,
  conversation: (hotelId: string, id: string) => [...careKeys.all, "conversation", hotelId, id] as const,
  alerts: (hotelId: string, status: AlertListQuery["status"]) => [...careKeys.all, "alerts", hotelId, status] as const,
  alertSettings: (hotelId: string) => [...careKeys.all, "alert-settings", hotelId] as const,
};

/** Chats move while staff look at them (the AI answers, a customer asks for a person): refreshed every 5 seconds. */
const LIVE_MS = 5000;

export function useInbox(hotelId: string | undefined, filter: InboxFilter) {
  return useQuery({
    queryKey: careKeys.inbox(hotelId ?? "", filter),
    queryFn: () => careService.getInbox(hotelId!, { filter, pageSize: 50 }),
    enabled: !!hotelId,
    refetchInterval: LIVE_MS,
  });
}

export function useInboxCount(hotelId: string | undefined) {
  return useQuery({
    queryKey: careKeys.inboxCount(hotelId ?? ""),
    queryFn: () => careService.getInboxCount(hotelId!),
    enabled: !!hotelId,
    refetchInterval: 30_000,
    // Staff without CUSTOMER_CARE get 403: no badge, no retry storm.
    retry: false,
  });
}

export function useInboxConversation(hotelId: string | undefined, id: string | null) {
  return useQuery({
    queryKey: careKeys.conversation(hotelId ?? "", id ?? ""),
    queryFn: () => careService.getInboxConversation(hotelId!, id!),
    enabled: !!hotelId && !!id,
    refetchInterval: LIVE_MS,
  });
}

/** Take over, write, hand back: each answers with the conversation, written into its cache; the lists refresh. */
export function useInboxAction(hotelId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (action: { kind: "take" | "handBack"; id: string } | { kind: "send"; id: string; content: string }) => {
      if (action.kind === "send") return careService.sendStaffMessage(hotelId!, action.id, action.content);
      if (action.kind === "take") return careService.takeOverConversation(hotelId!, action.id);
      return careService.handBackConversation(hotelId!, action.id);
    },
    onSuccess: (conversation: InboxConversation) => {
      queryClient.setQueryData(careKeys.conversation(hotelId ?? "", conversation.id), conversation);
      void queryClient.invalidateQueries({ queryKey: [...careKeys.all, "inbox"] });
      void queryClient.invalidateQueries({ queryKey: [...careKeys.all, "inbox-count"] });
    },
    onSettled: (_data, _error, action) => {
      void queryClient.invalidateQueries({ queryKey: careKeys.conversation(hotelId ?? "", action.id) });
    },
  });
}

export function useAlerts(hotelId: string | undefined, status: AlertListQuery["status"]) {
  return useQuery({
    queryKey: careKeys.alerts(hotelId ?? "", status),
    queryFn: () => careService.getAlerts(hotelId!, { status, pageSize: 50 }),
    enabled: !!hotelId,
    refetchInterval: 60_000,
    retry: false,
  });
}

export function useAlertSettings(hotelId: string | undefined) {
  return useQuery({
    queryKey: careKeys.alertSettings(hotelId ?? ""),
    queryFn: () => careService.getAlertSettings(hotelId!),
    enabled: !!hotelId,
    refetchInterval: 60_000,
    retry: false,
  });
}

export function useAlertAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (action: { kind: "take"; id: string } | { kind: "resolve"; id: string; note: string }) =>
      action.kind === "take" ? careService.takeAlert(action.id) : careService.resolveAlert(action.id, action.note),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: [...careKeys.all, "alerts"] });
      void queryClient.invalidateQueries({ queryKey: [...careKeys.all, "alert-settings"] });
    },
  });
}

export function useUpdateAlertSettings(hotelId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ratingThreshold: number) => careService.updateAlertSettings(hotelId!, ratingThreshold),
    onSuccess: (settings) => queryClient.setQueryData(careKeys.alertSettings(hotelId ?? ""), settings),
  });
}
