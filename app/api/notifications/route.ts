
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

type EmailMessage = {
  subject: string;
  text: string;
  html: string;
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
// SUPABASE CONNECTION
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
// CRON AUTHENTICATION
// ============================================

function authorised(request: NextRequest) {
  const secret = process.env.CRON_SECRET;

  if (!secret || secret.length < 32) {
    return false;
  }

  const received = Buffer.from(
    request.headers.get("authorization") || ""
  );

  const expected = Buffer.from(`Bearer ${secret}`);

  if (received.length !== expected.length) {
    return false;
  }

  return timingSafeEqual(received, expected);
}

// ============================================
// VALIDATION
// ============================================

function validEmail(email: string) {
  return (
    typeof email === "string" &&
    email.length <= 254 &&
    /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)
  );
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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
    throw new Error("Email or RSVP configuration incomplete.");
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
// SHARED OUTLOOK-COMPATIBLE EMAIL DESIGN
// ============================================

function emailLayout(
  heading: string,
  content: string
) {
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport"
    content="width=device-width, initial-scale=1">
  <title>PharmacyAppointments</title>
</head>

<body style="
  margin:0;
  padding:0;
  background-color:#f4f8f8;
  font-family:Arial,Helvetica,sans-serif;
  color:#263838;
">

<table role="presentation"
  width="100%"
  cellspacing="0"
  cellpadding="0"
  border="0"
  bgcolor="#f4f8f8">

  <tr>
    <td align="center" style="padding:24px 10px;">

      <table role="presentation"
        width="600"
        cellspacing="0"
        cellpadding="0"
        border="0"
        bgcolor="#ffffff"
        style="width:100%;max-width:600px;">

        <tr>
          <td bgcolor="#075e59"
            style="padding:28px;color:#ffffff;">

            <h1 style="
              margin:0;
              color:#ffffff;
              font-size:25px;
              font-family:Arial,sans-serif;
            ">
              PharmacyAppointments
            </h1>

            <p style="
              color:#d1fae5;
              margin:10px 0 0;
            ">
              South Africa · Community Pharmacy
            </p>

          </td>
        </tr>

        <tr>
          <td style="
            padding:28px;
            line-height:1.7;
            font-size:15px;
          ">

            <h2 style="color:#075e59;margin-top:0;">
              ${escapeHtml(heading)}
            </h2>

            ${content}

            <p>
              Kind regards,<br>
              <strong>PharmacyAppointments</strong>
            </p>

          </td>
        </tr>

        <tr>
          <td
            align="center"
            bgcolor="#edf6f4"
            style="
              padding:20px;
              color:#647878;
              font-size:12px;
            "
          >
            PharmacyAppointments · South Africa
            <br>
            Automated appointment notification
          </td>
        </tr>

      </table>

    </td>
  </tr>

</table>

</body>
</html>
`;
}

// ============================================
// CLICKABLE EMAIL BUTTON
// ============================================

function emailButton(
  url: string,
  label: string,
  color = "#075e59"
) {
  return `
    <table
      role="presentation"
      width="100%"
      cellspacing="0"
      cellpadding="0"
      border="0"
    >
      <tr>
        <td align="center"
          style="padding:10px 0;">

          <table
            role="presentation"
            cellspacing="0"
            cellpadding="0"
            border="0"
          >
            <tr>
              <td
                bgcolor="${color}"
                align="center"
                style="
                  border-radius:8px;
                  mso-padding-alt:16px 28px;
                "
              >
                <a
                  href="${escapeHtml(url)}"
                  target="_blank"
                  rel="noopener noreferrer"
                  style="
                    display:inline-block;
                    background-color:${color};
                    color:#ffffff;
                    padding:16px 28px;
                    font-size:16px;
                    font-weight:bold;
                    font-family:Arial,Helvetica,sans-serif;
                    text-decoration:underline;
                    border-radius:8px;
                    mso-padding-alt:0;
                  "
                >
                  ${escapeHtml(label)}
                </a>
              </td>
            </tr>
          </table>

        </td>
      </tr>
    </table>
  `;
}

// ============================================
// PHARMACY RSVP EMAIL
// ============================================

function pharmacyEmail(
  appUrl: string,
  token: string
): EmailMessage {

  const baseUrl = `${appUrl}/pharmacy/rsvp`;

  // The private token remains in the URL fragment.
  // Opening a link never changes appointment status.

  const rsvpUrl =
    `${baseUrl}#token=${encodeURIComponent(token)}`;

  const acceptUrl =
    `${rsvpUrl}&decision=accept`;

  const declineUrl =
    `${rsvpUrl}&decision=decline`;

  const subject =
    "New appointment request | PharmacyAppointments";

  const text = [
    "Dear Pharmacy Team,",
    "",
    "A new appointment request has been received.",
    "",
    "ACCEPT APPOINTMENT:",
    acceptUrl,
    "",
    "DECLINE APPOINTMENT:",
    declineUrl,
    "",
    "VIEW APPOINTMENT:",
    rsvpUrl,
    "",
    "Confirm your response on the secure webpage.",
    "",
    "Decline reason options:",
    "1. Pharmacy is overbooked",
    "2. Nurse not available",
    "3. Reschedule to the following week",
    "4. Pharmacist not available",
    "5. Healthcare service unavailable",
    "",
    "You may suggest an alternative date and time.",
    "",
    "If the buttons do not work, copy the complete",
    "private link into your browser.",
    "",
    rsvpUrl,
    "",
    "This private link expires at the appointment",
    "start time. Do not forward it.",
    "",
    "Kind regards,",
    "PharmacyAppointments",
  ].join("\n");

  const html = emailLayout(
    "New appointment request",
    `
      <p>Dear Pharmacy Team,</p>

      <p>
        A new appointment request has been
        received through PharmacyAppointments.
      </p>

      <p>
        Please select your response below.
      </p>

      ${emailButton(
        acceptUrl,
        "ACCEPT APPOINTMENT",
        "#15803d"
      )}

      ${emailButton(
        declineUrl,
        "DECLINE APPOINTMENT",
        "#b91c1c"
      )}

      ${emailButton(
        rsvpUrl,
        "VIEW APPOINTMENT",
        "#075e59"
      )}

      <p>
        <strong>
          Your response will only be recorded
          after you confirm it on the secure page.
        </strong>
      </p>

      <table
        role="presentation"
        width="100%"
        cellspacing="0"
        cellpadding="0"
        border="0"
      >
        <tr>
          <td bgcolor="#edf8f5"
            style="padding:18px;">

            <strong>Decline reason options</strong>

            <ol>
              <li>Pharmacy is overbooked</li>
              <li>Nurse not available</li>
              <li>Reschedule to the following week</li>
              <li>Pharmacist not available</li>
              <li>Healthcare service unavailable</li>
            </ol>

            <p>
              You may also suggest an alternative
              appointment date and time.
            </p>

          </td>
        </tr>
      </table>

      <div style="
        background:#f4f8f8;
        padding:16px;
        margin-top:20px;
      ">

        <strong>Buttons not working?</strong>

        <p>
          Copy the complete private link below
          and paste it into Google Chrome.
        </p>

        <p style="
          font-size:12px;
          word-break:break-all;
          overflow-wrap:anywhere;
          color:#075e59;
        ">
          ${escapeHtml(rsvpUrl)}
        </p>

      </div>

      <div style="
        background:#fff8e8;
        padding:16px;
        margin-top:20px;
      ">

        <strong>Confidentiality</strong>

        <p>
          This private link expires at the
          appointment start time.
          Do not forward it.
        </p>

        <p>
          Patient identity, medical aid details
          and clinical information are not
          included in this email.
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
): EmailMessage {

  const bookingUrl =
    `${appUrl}/book/${encodeURIComponent(pharmacyId)}`;

  const subject =
    "Appointment request update | PharmacyAppointments";

  const text = [
    "Dear Patient,",
    "",
    "Your appointment request has an update.",
    "",
    "Please use your private booking tracking",
    "code to check the latest appointment status.",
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
        Please check your appointment status
        using your private booking tracking code.
      </p>

      ${emailButton(
        bookingUrl,
        "CHECK APPOINTMENT STATUS"
      )}

      <p>
        If the button does not open, copy
        the following link into your browser:
      </p>

      <p style="word-break:break-all;">
        ${escapeHtml(bookingUrl)}
      </p>

      <div style="
        background:#edf8f5;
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

  let config: ReturnType<typeof configuration>;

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
        // LOAD BOOKING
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
        // VERIFY RECIPIENT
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

        let email: EmailMessage;

        // ====================================
        // PHARMACY APPOINTMENT REQUEST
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

          // Signed private appointment token.

          const token = issueRsvp(
            notification.booking_id,
            booking.data.requested_at,
            recipient
          );

          email = pharmacyEmail(
            config.appUrl,
            token
          );

        } else {

          // ==================================
          // PATIENT ACCEPTED / DECLINED EMAIL
          // ==================================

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

          // Never disclose clinical details,
          // identity information or tracking codes.

          email = patientEmail(
            config.appUrl,
            booking.data.pharmacy_id
          );
        }

        // ====================================
        // SEND EMAIL WITH RESEND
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
        // HANDLE PROVIDER RESPONSE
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
        // RECORD SUCCESS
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

        // Never automatically resend if delivery
        // may already have been accepted.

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
// CRON AND MANUAL INVOCATION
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
