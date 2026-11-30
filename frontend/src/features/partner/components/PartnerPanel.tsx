import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";

export function PartnerPanel({
  children,
  className = "",
  id,
}: {
  children: ReactNode;
  className?: string;
  /** Anchor for links that scroll to this panel. */
  id?: string;
}) {
  return (
    <Card id={id} className={`bg-card shadow-card ${className}`}>
      {children}
    </Card>
  );
}
