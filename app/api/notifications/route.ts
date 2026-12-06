
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 60;

const BATCH_SIZE = 3;
const MAX_ATTEMPTS = 3;

type Notification = {
  id: string;
  booking_id: string;
  recipient_email: string;
  notification_type: string;
  delivery_status: string;
  attempts: number;
};

function reply(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

// ============================================
// SUPABASE SERVER CONNECTION
// ============================================

function database() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error("Database configuration incomplete.");
  }

  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          cache: "no-store",
        }),
    },
  });
}

// ============================================
// PROTECT NOTIFICATION ENDPOINT
// ============================================

function authorised(request: NextRequest) {
  const secret = process.env.CRON_SECRET;

  if (!secret || secret.length < 32) {
    return false;
  }

  const received = Buffer.from(
    request.headers.get("authorization") || ""
  );

  const expected = Buffer.from(
    `Bearer ${secret}`
  );

  if (received.length !== expected.length) {
    return false;
  }

  return timingSafeEqual(received, expected);
}

// ============================================
// EMAIL VALIDATION
// ============================================

function validEmail(email: string) {
  return (
    typeof email === "string" &&
    email.length <= 254 &&
    /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)
  );
}

// ============================================
// CONFIGURATION
// ============================================

function configuration() {
  const apiKey = process.env.RESEND_API_KEY || "";
  const from = process.env.PA_EMAIL_FROM || "";
  const appUrl = process.env.PA_APP_URL || "";

  if (!apiKey || !from || !appUrl) {
    throw new Error("Email configuration incomplete.");
  }

  const url = new URL(appUrl);

  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password
  ) {
    throw new Error("Invalid application URL.");
  }

  return {
    apiKey,
    from,
    appUrl: url.origin,
  };
}

// ============================================
// PHARMACY EMAIL TEMPLATE
// ============================================

function pharmacyEmail(appUrl: string) {
  const dashboardUrl =
    `${appUrl}/pharmacy/appointments`;

  const subject =
    "New appointment request | PharmacyAppointments";

  const text = [
    "Dear Pharmacy Team,",
    "",
    "A new appointment request has been received.",
    "",
    "Please sign in to your secure PharmacyAppointments dashboard to review the request.",
    "",
    dashboardUrl,
    "",
    "You can accept, decline or propose an alternative appointment time through the dashboard when available.",
    "",
    "For patient confidentiality, personal and clinical information is not included in this email.",
    "",
    "Kind regards,",
    "PharmacyAppointments",
  ].join("\n");

  const html = `
    <!DOCTYPE html>
    <html>
      <body style="
        margin:0;
        padding:24px;
        background:#f4f8f8;
        font-family:Arial,Helvetica,sans-serif;
        color:#263838;
      ">
        <div style="
          max-width:600px;
          margin:auto;
          background:white;
          border-radius:16px;
          overflow:hidden;
          border:1px solid #dce8e6;
        ">
          <div style="
            background:#075e59;
            color:white;
            padding:28px;
          ">
            <h1 style="
              margin:0;
              font-size:25px;
            ">
              PharmacyAppointments
            </h1>
            <p style="
              margin-bottom:0;
              color:#cdebe6;
            ">
              South Africa · Community Pharmacy
            </p>
          </div>

          <div style="
            padding:28px;
            line-height:1.7;
          ">
            <h2 style="color:#075e59;">
              New appointment request
            </h2>

            <p>Dear Pharmacy Team,</p>

            <p>
              A new appointment request has been
              received through PharmacyAppointments.
            </p>

            <p>
              Please sign in to your secure
              pharmacy dashboard to review the request.
            </p>

            <p style="
              text-align:center;
              margin:30px 0;
            ">
              <a
                href="${dashboardUrl}"
                style="
                  display:inline-block;
                  background:#075e59;
                  color:white;
                  padding:14px 24px;
                  text-decoration:none;
                  border-radius:8px;
                  font-weight:bold;
                "
              >
                View Appointment Requests
              </a>
            </p>

            <div style="
              background:#edf8f5;
              border-radius:8px;
              padding:18px;
              margin-top:24px;
            ">
              <strong>Patient confidentiality</strong>
              <p style="margin-bottom:0;">
                Patient identity, medical aid details
                and clinical information are not
                included in this email.
              </p>
            </div>

            <p>
              Kind regards,<br />
              <strong>PharmacyAppointments</strong>
            </p>
          </div>

          <div style="
            background:#f4f8f8;
            text-align:center;
            padding:20px;
            font-size:12px;
            color:#647878;
          ">
            PharmacyAppointments · South Africa
            <br />
            Automated appointment notification
          </div>
        </div>
      </body>
    </html>
  `;

  return { subject, text, html };
}

// ============================================
// PROCESS EMAIL NOTIFICATION QUEUE
// ============================================

async function processNotifications(
  request: NextRequest
) {
  if (!authorised(request)) {
    return reply(
      {
        success: false,
        error: "Unauthorised.",
      },
      401
    );
  }

  if (
    process.env.PA_NOTIFICATIONS_ENABLED !== "true"
  ) {
    return reply({
      success: true,
      enabled: false,
      message: "Email notifications are disabled.",
    });
  }

  if (
    process.env.PA_PRIVACY_NOTICE_APPROVED !== "true"
  ) {
    return reply(
      {
        success: false,
        error: "Privacy notice approval required.",
      },
      503
    );
  }

  let config;

  try {
    config = configuration();
  } catch {
    return reply(
      {
        success: false,
        error: "Email configuration incomplete.",
      },
      503
    );
  }

  try {
    const supabase = database();

    // Only process pharmacy notifications.
    // Patient outcome emails remain queued.

    const { data, error } = await supabase
      .from("pa_booking_notifications")
      .select(
        "id,booking_id,recipient_email,notification_type,delivery_status,attempts"
      )
      .eq("delivery_status", "queued")
      .eq("notification_type", "new_booking")
      .lt("attempts", MAX_ATTEMPTS)
      .order("created_at", {
        ascending: true,
      })
      .limit(BATCH_SIZE);

    if (error) {
      console.error(
        "Notification queue error:",
        error.code
      );

      return reply(
        {
          success: false,
          error: "Unable to load notification queue.",
        },
        503
      );
    }

    const notifications =
      (data || []) as Notification[];

    let sent = 0;
    let failed = 0;
    let skipped = 0;
    let reviewRequired = 0;

    for (const notification of notifications) {
      const attempts =
        (notification.attempts || 0) + 1;

      // Atomically claim the notification.
      // Concurrent workers cannot claim the same
      // queued row twice.

      const claim = await supabase
        .from("pa_booking_notifications")
        .update({
          delivery_status: "processing",
          attempts,
          last_error: null,
        })
        .eq("id", notification.id)
        .eq("delivery_status", "queued")
        .eq("attempts", notification.attempts)
        .select("id")
        .maybeSingle();

      if (claim.error || !claim.data) {
        skipped++;
        continue;
      }

      let deliveryStarted = false;
      let providerAccepted = false;

      try {
        // Retrieve pharmacy identity only.

        const booking = await supabase
          .from("pa_bookings")
          .select("pharmacy_id,status")
          .eq("id", notification.booking_id)
          .maybeSingle();

        if (booking.error) {
          throw new Error("Booking lookup failed.");
        }

        if (!booking.data) {
          throw new Error("Booking unavailable.");
        }

        // Confirm the recipient is still the
        // verified pharmacy booking email.

        const settings = await supabase
          .from("pa_booking_settings")
          .select(
            "booking_enabled,booking_email,email_verified"
          )
          .eq(
            "pharmacy_id",
            booking.data.pharmacy_id
          )
          .maybeSingle();

        if (settings.error) {
          throw new Error("Settings lookup failed.");
        }

        const recipient =
          notification.recipient_email
            ?.trim()
            .toLowerCase() || "";

        const verifiedEmail =
          settings.data?.booking_email
            ?.trim()
            .toLowerCase() || "";

        if (
          !settings.data?.booking_enabled ||
          !settings.data?.email_verified ||
          !validEmail(recipient) ||
          recipient !== verifiedEmail
        ) {
          throw new Error(
            "Pharmacy recipient not verified."
          );
        }

        // Do not include patient data in emails.

        const email = pharmacyEmail(config.appUrl);

        deliveryStarted = true;

        const response = await fetch(
          "https://api.resend.com/emails",
          {
            method: "POST",
            headers: {
              Authorization:
                `Bearer ${config.apiKey}`,
              "Content-Type": "application/json",
              "Idempotency-Key":
                `pa-notification-${notification.id}`,
            },
            body: JSON.stringify({
              from: config.from,
              to: [recipient],
              subject: email.subject,
              html: email.html,
              text: email.text,
            }),
            cache: "no-store",
            signal: AbortSignal.timeout(10000),
          }
        );

        if (!response.ok) {
          // Explicit rejection: record failure.
          // Ambiguous server errors require review.

          const definiteRejection = [
            400, 401, 403, 404, 422, 429,
          ].includes(response.status);

          if (definiteRejection) {
            deliveryStarted = false;
          }

          throw new Error(
            `Email provider HTTP ${response.status}.`
          );
        }

        providerAccepted = true;

        const result = await response.json();

        if (
          typeof result.id !== "string" ||
          !result.id
        ) {
          throw new Error(
            "Provider confirmation unavailable."
          );
        }

        // Record provider acceptance.

        const update = await supabase
          .from("pa_booking_notifications")
          .update({
            delivery_status: "sent",
            provider_message_id: result.id,
            sent_at: new Date().toISOString(),
            last_error: null,
          })
          .eq("id", notification.id)
          .eq("delivery_status", "processing")
          .select("id")
          .maybeSingle();

        if (update.error || !update.data) {
          throw new Error(
            "Unable to record provider acceptance."
          );
        }

        sent++;
      } catch {
        // If delivery may already have occurred,
        // do not automatically resend.
        // Leave the row processing for review.

        const uncertain =
          deliveryStarted || providerAccepted;

        const update = await supabase
          .from("pa_booking_notifications")
          .update({
            delivery_status: uncertain
              ? "processing"
              : "failed",
            last_error: uncertain
              ? "Delivery outcome uncertain. Manual reconciliation required."
              : "Notification failed. Check configuration and verified recipient.",
          })
          .eq("id", notification.id)
          .eq("delivery_status", "processing")
          .select("id")
          .maybeSingle();

        if (
          uncertain ||
          update.error ||
          !update.data
        ) {
          reviewRequired++;
        } else {
          failed++;
        }

        console.error(
          "Notification processing unsuccessful."
        );
      }
    }

    return reply({
      success: true,
      enabled: true,
      selected: notifications.length,
      sent,
      failed,
      skipped,
      review_required: reviewRequired,
    });

  } catch {
    console.error(
      "Notification worker failed."
    );

    return reply(
      {
        success: false,
        error: "Unable to process notifications.",
      },
      500
    );
  }
}

// ============================================
// VERCEL CRON AND MANUAL INVOCATION
// ============================================

export async function GET(
  request: NextRequest
) {
  return processNotifications(request);
}

export async function POST(
  request: NextRequest
) {
  return processNotifications(request);
}
