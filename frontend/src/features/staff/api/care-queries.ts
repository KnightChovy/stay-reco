"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AlertListQuery } from "@stayreco/shared";
import i18n from "@/i18n";
import { getApiErrorMessage } from "@/lib/api-error";
import { useNotice } from "@/components/common/NoticeProvider";
import * as careService from "@/services/care.service";

/** The alerts (3.8.4) of the staff portal. */
export const careKeys = {
  all: ["care"] as const,
  alerts: (hotelId: string, status: AlertListQuery["status"]) => [...careKeys.all, "alerts", hotelId, status] as const,
  alertSettings: (hotelId: string) => [...careKeys.all, "alert-settings", hotelId] as const,
};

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
  const { showNotice } = useNotice();
  return useMutation({
    mutationFn: (action: { kind: "take"; id: string } | { kind: "resolve"; id: string; note: string }) =>
      action.kind === "take" ? careService.takeAlert(action.id) : careService.resolveAlert(action.id, action.note),
    onSuccess: (_alert, action) =>
      showNotice(i18n.t(action.kind === "take" ? "staffOps:toast.alertTaken" : "staffOps:toast.alertClosed")),
    onError: (error) => showNotice(getApiErrorMessage(error, i18n.t("staffOps:common.actionFailed")), "error"),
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
