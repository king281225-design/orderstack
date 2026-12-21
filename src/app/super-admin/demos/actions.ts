"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { updateDemoBooking } from "@/lib/data/demo-bookings";

const schema = z.object({
  status: z.enum(["NEW", "CONTACTED", "SCHEDULED", "DONE", "WON", "LOST"]),
  teamNotes: z.string().max(3000).optional(),
});

export async function updateDemoBookingAction(id: string, formData: FormData) {
  await requireRole("SUPER_ADMIN");
  const parsed = schema.safeParse({
    status: formData.get("status"),
    teamNotes: typeof formData.get("teamNotes") === "string" ? formData.get("teamNotes") : undefined,
  });
  if (!parsed.success) return;
  await updateDemoBooking(id, { status: parsed.data.status, teamNotes: parsed.data.teamNotes?.trim() || null });
  revalidatePath("/super-admin/demos");
}
