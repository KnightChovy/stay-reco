"use client";

import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";

export function ManagerPanel({
  children,
  className = "",
  id,
}: {
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <Card id={id} className={`bg-card shadow-card ${className}`}>
      {children}
    </Card>
  );
}
