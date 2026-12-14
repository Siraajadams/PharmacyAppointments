
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  parseRsvp,
  verifyRsvp
} from "../../../lib/pa-rsvp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reasons = [
  "overbooked",
  "nurse_unavailable",
  "next_week",
  "pharmacist_unavailable",
  "service_unavailable"
];

function reply(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer"
    }
  });
}

export async function POST(request: NextRequest) {
  try {
    const raw = await request.text();

    if (raw.length > 4096) {
      return reply({
        error: "Invalid request."
      }, 400);
    }

    let body;

    try {
      body = JSON.parse(raw);
    } catch {
      return reply({
        error: "Invalid request."
      }, 400);
    }

    if (
      !body ||
      typeof body !== "object" ||
      !["view", "accept", "decline"].includes(body.action)
    ) {
      return reply({
        error: "Invalid request."
      }, 400);
    }

    const token = parseRsvp(body.token);

    if (!token) {
      return reply({
        error: "This appointment link is invalid or expired."
      }, 403);
    }

    const url =
      process.env.NEXT_PUBLIC_SUPABASE_URL;

    const key =
      process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (
      !url ||
      !key ||
      process.env.PA_PRIVACY_NOTICE_APPROVED !== "true"
    ) {
      return reply({
        error: "Appointment response unavailable."
      }, 503);
    }

    const db = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false
      },
      global: {
        fetch: (input, init) =>
          fetch(input, {
            ...init,
            cache: "no-store"
          })
      }
    });

    const booking = await db
      .from("pa_bookings")
      .select(
        "id,pharmacy_id,status,requested_at,decline_reason,suggested_appointment_at"
      )
      .eq("id", token.id)
      .maybeSingle();

    if (booking.error) {
      return reply({
        error: "Unable to load appointment."
      }, 503);
    }

    if (!booking.data) {
      return reply({
        error: "This appointment link is invalid or expired."
      }, 403);
    }

    const b = booking.data;

    const [settings, pharmacy] = await Promise.all([
      db
        .from("pa_booking_settings")
        .select(
          "booking_enabled,email_verified,booking_email"
        )
        .eq("pharmacy_id", b.pharmacy_id)
        .maybeSingle(),

      db
        .from("pa_pharmacies")
        .select("name")
        .eq("id", b.pharmacy_id)
        .eq("active", true)
        .eq("services_verified", true)
        .maybeSingle()
    ]);

    if (settings.error || pharmacy.error) {
      return reply({
        error: "Unable to verify pharmacy."
      }, 503);
    }

    const email = settings.data?.booking_email;

    if (
      !settings.data?.booking_enabled ||
      !settings.data.email_verified ||
      !email ||
      !pharmacy.data ||
      !verifyRsvp(token, email, b.requested_at)
    ) {
      return reply({
        error: "This appointment link is invalid or no longer authorised."
      }, 403);
    }

    const details = {
      pharmacy_name: pharmacy.data.name,
      status: b.status,
      requested_at: b.requested_at,
      decline_reason: b.decline_reason,
      suggested_appointment_at:
        b.suggested_appointment_at
    };

    if (body.action === "view") {
      return reply({
        success: true,
        booking: details
      });
    }

    if (b.status !== "pending") {
      return reply({
        error: "This appointment has already been answered."
      }, 409);
    }

    let reason: string | null = null;
    let suggested: string | null = null;

    if (body.action === "decline") {

      if (
        typeof body.reason !== "string" ||
        !reasons.includes(body.reason)
      ) {
        return reply({
          error: "Select a valid decline reason."
        }, 400);
      }

      reason = body.reason;

      if (body.date || body.time) {
        const date = body.date;
        const time = body.time;

        if (
          typeof date !== "string" ||
          typeof time !== "string" ||
          !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
          !/^([01]\d|2[0-3]):(00|30)$/.test(time)
        ) {
          return reply({
            error: "Select a valid alternative date and time."
          }, 400);
        }

        const check =
          new Date(`${date}T00:00:00Z`);

        const at =
          new Date(`${date}T${time}:00+02:00`);

        if (
          !Number.isFinite(check.getTime()) ||
          check.toISOString().slice(0, 10) !== date ||
          !Number.isFinite(at.getTime()) ||
          at.getTime() < Date.now() + 3600000
        ) {
          return reply({
            error: "Choose a future alternative at least one hour ahead."
          }, 400);
        }

        const slots = await db.rpc(
          "pa_available_slots",
          {
            p_pharmacy_id: b.pharmacy_id,
            p_date: date
          }
        );

        if (slots.error) {
          return reply({
            error: "Unable to check alternative availability."
          }, 503);
        }

        if (
          !(slots.data || []).some(
            (row: { slot_time: string }) =>
              row.slot_time === time
          )
        ) {
          return reply({
            error: "That alternative is not available. Choose another time."
          }, 409);
        }

        suggested = at.toISOString();
      }
    }

    // Only a pending appointment may be answered.

    const updated = await db
      .from("pa_bookings")
      .update({
        status:
          body.action === "accept"
            ? "accepted"
            : "declined",

        decline_reason: reason,

        suggested_appointment_at: suggested
      })
      .eq("id", b.id)
      .eq("status", "pending")
      .eq("requested_at", b.requested_at)
      .gt("requested_at", new Date().toISOString())
      .select(
        "status,requested_at,decline_reason,suggested_appointment_at"
      )
      .maybeSingle();

    if (updated.error) {
      console.error(
        "RSVP update failed:",
        updated.error.code
      );

      return reply({
        error: "Unable to save response. Please contact support."
      }, 503);
    }

    if (!updated.data) {
      return reply({
        error: "The request has expired or already been answered."
      }, 409);
    }

    return reply({
      success: true,
      booking: {
        pharmacy_name: pharmacy.data.name,
        ...updated.data
      }
    });

  } catch {
    console.error("RSVP processing failed.");

    return reply({
      error: "Appointment response unavailable."
    }, 503);
  }
}
