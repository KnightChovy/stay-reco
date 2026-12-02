"use client";

import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { getApiErrorMessage } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import * as partnerService from "@/services/partner.service";
import { usePartnerActions } from "../components";

/** Private file of a submitted request: ask for a fresh 5-minute signed link on every click. */
export function DocumentLink({
  documentId,
  label,
  className,
}: {
  documentId: string;
  label: string;
  className?: string;
}) {
  const { showNotice } = usePartnerActions();
  const [opening, setOpening] = useState(false);

  async function open() {
    // Open the tab inside the click handler, before awaiting, so the popup is not blocked.
    const tab = window.open("", "_blank");
    setOpening(true);
    try {
      const link = await partnerService.getVerificationDocumentLink(documentId);
      if (tab) tab.location.href = link.url;
      else window.location.assign(link.url);
    } catch (error) {
      tab?.close();
      showNotice(getApiErrorMessage(error), "error");
    } finally {
      setOpening(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void open()}
      disabled={opening}
      className={cn(
        "inline-flex items-center gap-1.5 text-left text-xs font-semibold text-primary hover:underline disabled:opacity-60",
        className,
      )}
    >
      {opening ? <Spinner className="size-3" /> : <ExternalLink size={12} />}
      {label}
    </button>
  );
}
