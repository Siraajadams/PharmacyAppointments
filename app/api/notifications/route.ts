
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { timingSafeEqual } from "node:crypto";
import { issueRsvp } from "../../../lib/pa-rsvp";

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

// ============================================
// STANDARD API RESPONSE
// ============================================

function reply(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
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
  const rsvpSecret = process.env.PA_RSVP_SECRET || "";

  if (
    !apiKey ||
    !from ||
    !appUrl ||
    rsvpSecret.length < 32
  ) {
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
// SHARED EMAIL DESIGN
// ============================================

function emailLayout(
  heading: string,
  content: string
) {
  return `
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
              ${heading}
            </h2>

            ${content}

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
}

// ============================================
// EMAIL BUTTON
// ============================================

function emailButton(
  url: string,
  label: string
) {
  return `
    <p style="
      text-align:center;
      margin:30px 0;
    ">
      <a href="${url}" style="
        display:inline-block;
        background:#075e59;
        color:white;
        padding:14px 24px;
        text-decoration:none;
        border-radius:8px;
        font-weight:bold;
      ">
        ${label}
      </a>
    </p>
  `;
}

// ============================================
// PHARMACY RSVP EMAIL TEMPLATE
// ============================================

function pharmacyEmail(
  appUrl: string,
  token: string
) {
  const rsvpUrl =
    `${appUrl}/pharmacy/rsvp#token=${encodeURIComponent(token)}`;

  const subject =
    "New appointment request | PharmacyAppointments";

  const text = [
    "Dear Pharmacy Team,",
    "",
    "A new appointment request has been received.",
    "",
    "Open your private appointment response link:",
    "",
    rsvpUrl,
    "",
    "You can accept or decline the appointment.",
    "",
    "If declining, please select a reason.",
    "",
    "You may also suggest an alternative appointment.",
    "",
    "Do not forward this private response link.",
    "",
    "Patient identity and clinical information are not included in this email.",
    "",
    "Kind regards,",
    "PharmacyAppointments",
  ].join("\n");

  const html = emailLayout(
    "New appointment request",
    `
      <p>Dear Pharmacy Team,</p>

      <p>
        A new appointment request has been received
        through PharmacyAppointments.
      </p>

      <p>
        Please respond to the appointment request
        using the private link below.
      </p>

      ${emailButton(
        rsvpUrl,
        "Respond to Appointment"
      )}

      <div style="
        background:#edf8f5;
        border-radius:10px;
        padding:18px;
        margin-top:24px;
      ">
        <strong>Available appointment actions</strong>

        <p style="color:#14675e;">
          &#10003; Accept appointment
        </p>

        <p style="color:#a52d2d;">
          &#10005; Decline appointment
        </p>

        <p>
          If declining, select a reason and optionally
          suggest an alternative appointment.
        </p>
      </div>

      <div style="
        background:#fff8e8;
        border-radius:8px;
        padding:16px;
        margin-top:20px;
      ">
        <strong>Confidentiality</strong>

        <p>
          This link is private and expires at the
          appointment start time. Do not forward it.
        </p>

        <p>
          Patient identity, medical aid details
          and clinical information are not included
          in this email.
        </p>
      </div>
    `
  );

  return {
    subject,
    text,
    html,
  };
}

// ============================================
// PATIENT STATUS UPDATE EMAIL
// ============================================

function patientEmail(
  appUrl: string,
  pharmacyId: string
) {
  const bookingUrl =
    `${appUrl}/book/${encodeURIComponent(pharmacyId)}`;

  const subject =
    "Appointment request update | PharmacyAppointments";

  const text = [
    "Dear Patient,",
    "",
    "Your appointment request has an update.",
    "",
    "Please use your private booking tracking code to check the latest appointment status.",
    "",
    bookingUrl,
    "",
    "Do not share your private tracking code.",
    "",
    "Kind regards,",
    "PharmacyAppointments",
  ].join("\n");

  const html = emailLayout(
    "Appointment request update",
    `
      <p>Dear Patient,</p>

      <p>
        Your appointment request has an update.
      </p>

      <p>
        Please check your appointment status using
        your private booking tracking code.
      </p>

      ${emailButton(
        bookingUrl,
        "Check Appointment Status"
      )}

      <div style="
        background:#edf8f5;
        border-radius:10px;
        padding:18px;
        margin-top:24px;
      ">
        <strong>Your appointment status</strong>

        <p>
          The pharmacy's response will be displayed
          on your private appointment tracking page.
        </p>

        <p>
          If your request was declined, you can
          view the reason and any suggested
          alternative appointment.
        </p>
      </div>

      <p>
        Keep your private booking tracking code
        secure. Do not share it with anyone.
      </p>
    `
  );

  return {
    subject,
    text,
    html,
  };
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
        error: "Email or RSVP configuration incomplete.",
      },
      503
    );
  }

  try {
    const supabase = database();

    // ========================================
    // LOAD QUEUED NOTIFICATIONS
    // ========================================

    const { data, error } = await supabase
      .from("pa_booking_notifications")
      .select(
        "id,booking_id,recipient_email,notification_type,delivery_status,attempts"
      )
      .eq("delivery_status", "queued")
      .in("notification_type", [
        "new_booking",
        "accepted",
        "declined",
      ])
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

    // ========================================
    // PROCESS EACH NOTIFICATION
    // ========================================

    for (const notification of notifications) {

      const attempts =
        (notification.attempts || 0) + 1;

      // Prevent two workers from claiming
      // the same notification simultaneously.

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

      let failureReason =
        "Notification failed. Check configuration.";

      try {

        // ====================================
        // LOAD BOOKING DETAILS
        // ====================================

        const booking = await supabase
          .from("pa_bookings")
          .select(
            "pharmacy_id,status,requested_at,email"
          )
          .eq("id", notification.booking_id)
          .maybeSingle();

        if (booking.error) {
          failureReason = "Booking lookup failed.";
          throw new Error(failureReason);
        }

        if (!booking.data) {
          failureReason = "Booking unavailable.";
          throw new Error(failureReason);
        }

        // ====================================
        // VERIFY EMAIL RECIPIENT
        // ====================================

        const recipient =
          notification.recipient_email
            ?.trim()
            .toLowerCase() || "";

        if (!validEmail(recipient)) {
          failureReason =
            "Invalid notification recipient.";

          throw new Error(failureReason);
        }

        let email: {
          subject: string;
          text: string;
          html: string;
        };

        // ====================================
        // NEW BOOKING: PHARMACY RSVP EMAIL
        // ====================================

        if (
          notification.notification_type ===
          "new_booking"
        ) {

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
            failureReason =
              "Pharmacy settings lookup failed.";

            throw new Error(failureReason);
          }

          const verifiedEmail =
            settings.data?.booking_email
              ?.trim()
              .toLowerCase() || "";

          if (
            !settings.data?.booking_enabled ||
            !settings.data?.email_verified ||
            recipient !== verifiedEmail
          ) {
            failureReason =
              "Pharmacy recipient not verified.";

            throw new Error(failureReason);
          }

          if (
            booking.data.status !== "pending"
          ) {
            failureReason =
              "Appointment is no longer pending.";

            throw new Error(failureReason);
          }

          const appointmentTime = new Date(
            booking.data.requested_at
          ).getTime();

          if (
            !Number.isFinite(appointmentTime) ||
            appointmentTime <= Date.now()
          ) {
            failureReason =
              "Appointment has expired.";

            throw new Error(failureReason);
          }

          // Generate signed appointment-specific
          // RSVP link.

          const token = issueRsvp(
            notification.booking_id,
            booking.data.requested_at,
            recipient
          );

          email = pharmacyEmail(
            config.appUrl,
            token
          );

        // ====================================
        // ACCEPTED / DECLINED: PATIENT EMAIL
        // ====================================

        } else {

          const patientEmailAddress =
            booking.data.email
              ?.trim()
              .toLowerCase() || "";

          if (
            recipient !== patientEmailAddress
          ) {
            failureReason =
              "Patient recipient does not match booking.";

            throw new Error(failureReason);
          }

          if (
            booking.data.status !==
              notification.notification_type
          ) {
            failureReason =
              "Patient notification no longer applicable.";

            throw new Error(failureReason);
          }

          // Patient email addresses are
          // self-reported. Never include identity,
          // clinical details or tracking secrets.

          email = patientEmail(
            config.appUrl,
            booking.data.pharmacy_id
          );
        }

        // ====================================
        // SEND EMAIL THROUGH RESEND
        // ====================================

        deliveryStarted = true;

        const response = await fetch(
          "https://api.resend.com/emails",
          {
            method: "POST",

            headers: {
              Authorization:
                `Bearer ${config.apiKey}`,

              "Content-Type":
                "application/json",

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

            signal:
              AbortSignal.timeout(10000),
          }
        );

        // ====================================
        // HANDLE RESEND RESPONSE
        // ====================================

        if (!response.ok) {

          const definiteRejection = [
            400,
            401,
            403,
            404,
            422,
            429,
          ].includes(response.status);

          if (definiteRejection) {
            deliveryStarted = false;
          }

          failureReason =
            `Email provider HTTP ${response.status}.`;

          throw new Error(failureReason);
        }

        providerAccepted = true;

        const result = await response.json();

        if (
          typeof result.id !== "string" ||
          !result.id
        ) {
          failureReason =
            "Provider confirmation unavailable.";

          throw new Error(failureReason);
        }

        // ====================================
        // RECORD SUCCESSFUL EMAIL SUBMISSION
        // ====================================

        const update = await supabase
          .from("pa_booking_notifications")
          .update({
            delivery_status: "sent",

            provider_message_id:
              result.id,

            sent_at:
              new Date().toISOString(),

            last_error: null,
          })
          .eq("id", notification.id)
          .eq("delivery_status", "processing")
          .select("id")
          .maybeSingle();

        if (update.error || !update.data) {
          failureReason =
            "Unable to record provider acceptance.";

          throw new Error(failureReason);
        }

        sent++;

      } catch {

        // ====================================
        // SAFE FAILURE HANDLING
        // ====================================

        // If the email may already have been
        // accepted, do not automatically resend.

        const uncertain =
          deliveryStarted ||
          providerAccepted;

        const update = await supabase
          .from("pa_booking_notifications")
          .update({
            delivery_status: uncertain
              ? "processing"
              : "failed",

            last_error: uncertain
              ? "Delivery outcome uncertain. Manual reconciliation required."
              : failureReason,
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
          "Notification processing unsuccessful:",
          uncertain
            ? "Manual reconciliation required."
            : failureReason
        );
      }
    }

    // ========================================
    // PROCESSING SUMMARY
    // ========================================

    return reply({
      success: true,
      enabled: true,

      selected:
        notifications.length,

      sent,
      failed,
      skipped,

      review_required:
        reviewRequired,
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
