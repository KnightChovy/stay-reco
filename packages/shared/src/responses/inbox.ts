import { z } from "zod";
import { ALERT_SEVERITIES, ALERT_STATUSES, ALERT_TYPES } from "../schemas/inbox";
import { isoDateTime, responseSchemas } from "./registry";

const personSchema = z.object({ id: z.uuid(), name: z.string() });

// ── Alerts ──

export const hotelAlertResponseSchema = z
  .object({
    id: z.uuid(),
    hotelId: z.uuid(),
    type: z.enum(ALERT_TYPES),
    severity: z.enum(ALERT_SEVERITIES),
    title: z.string(),
    evidence: z
      .record(z.string(), z.unknown())
      .describe(
        "What was found: `customerName`, `bookingCodes`, `count`, `windowHours` (bursts, failed payments); `rating`, `threshold`, `comment`, `bookingCode` (low rating); `availableBalance` (negative balance).",
      ),
    status: z.enum(ALERT_STATUSES),
    takenBy: personSchema.nullable(),
    takenAt: isoDateTime().nullable(),
    resolvedBy: personSchema.nullable(),
    resolvedAt: isoDateTime().nullable(),
    resolutionNote: z.string().nullable(),
    createdAt: isoDateTime(),
  })
  .register(responseSchemas, { id: "HotelAlert" });
export type HotelAlert = z.infer<typeof hotelAlertResponseSchema>;

export const alertSettingsResponseSchema = z
  .object({
    ratingThreshold: z.number(),
    open: z.number().int().describe("Alerts not taken yet."),
    inProgress: z.number().int(),
  })
  .register(responseSchemas, { id: "AlertSettings" });
export type AlertSettings = z.infer<typeof alertSettingsResponseSchema>;
