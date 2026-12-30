import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { timingSafeEqual } from "node:crypto";
import { issueRsvp } from "../../../lib/pa-rsvp-passwordless";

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

const REASONS: Record<string, string> = {
  overbooked: "Pharmacy is overbooked",
  nurse_unavailable: "Nurse not available",
  next_week: "Please reschedule to the following week",
  pharmacist_unavailable: "Pharmacist not available",
  service_unavailable: "Healthcare service unavailable",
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
    throw new Error(
      "Database configuration incomplete."
    );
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
  const apiKey =
    process.env.RESEND_API_KEY || "";

  const from =
    process.env.PA_EMAIL_FROM || "";

  const appUrl =
    process.env.PA_APP_URL || "";

  const rsvpSecret =
    process.env.PA_RSVP_SECRET || "";

  if (
    !apiKey ||
    !from ||
    !appUrl ||
    Buffer.byteLength(rsvpSecret) < 32
  ) {
    throw new Error(
      "Email or RSVP configuration incomplete."
    );
  }

  const url = new URL(appUrl);

  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password
  ) {
    throw new Error(
      "Invalid application URL."
    );
  }

  return {
    apiKey,
    from,
    appUrl: url.origin,
  };
}

// ============================================
// SOUTH AFRICAN APPOINTMENT DATE AND TIME
// ============================================

function formatAppointment(value: string) {
  const date = new Date(value);

  if (!Number.isFinite(date.getTime())) {
    return "Not available";
  }

  return (
    date.toLocaleString("en-ZA", {
      timeZone: "Africa/Johannesburg",
      dateStyle: "full",
      timeStyle: "short",
    }) + " (SAST)"
  );
}

// ============================================
// SHARED EMAIL DESIGN
// OUTLOOK / GMAIL / MOBILE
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
      content="width=device-width,initial-scale=1">

<title>PharmacyAppointments</title>

</head>

<body style="
  margin:0;
  padding:0;
  background:#f2f6f5;
  font-family:Arial,Helvetica,sans-serif;
  color:#243c3a;
">

<table
  role="presentation"
  width="100%"
  cellspacing="0"
  cellpadding="0"
  border="0"
  bgcolor="#f2f6f5"
>

<tr>
<td align="center"
    style="padding:24px 12px;">

<!--[if mso]>
<table role="presentation" width="600"
cellspacing="0" cellpadding="0" border="0">
<tr><td>
<![endif]-->

<table
  role="presentation"
  width="100%"
  cellspacing="0"
  cellpadding="0"
  border="0"
  bgcolor="#ffffff"
  style="
    max-width:600px;
    border:1px solid #dce7e4;
  "
>

<tr>
<td
  bgcolor="#14675e"
  style="padding:24px;color:#ffffff;"
>

<div style="
  color:#ffffff;
  font-size:24px;
  line-height:30px;
  font-weight:bold;
">
PharmacyAppointments
</div>

<div style="
  color:#e5f5f2;
  padding-top:6px;
  font-size:13px;
  line-height:20px;
">
Community Pharmacy &middot; South Africa
</div>

</td>
</tr>

<tr>
<td style="
  padding:24px;
  font-size:15px;
  line-height:23px;
  color:#243c3a;
">

<h1 style="
  margin:0 0 18px;
  font-size:23px;
  line-height:29px;
  color:#164b45;
">
${escapeHtml(heading)}
</h1>

${content}

<p style="margin:24px 0 0;">
Kind regards,<br>
<strong>PharmacyAppointments</strong>
</p>

</td>
</tr>

<tr>
<td
  bgcolor="#eaf2f0"
  style="
    padding:16px 24px;
    font-size:12px;
    line-height:18px;
    color:#536b68;
  "
>

Automated appointment notification
&middot; Confidential

</td>
</tr>

</table>

<!--[if mso]>
</td></tr></table>
<![endif]-->

</td>
</tr>
</table>

</body>
</html>
`;
}

// ============================================
// EMAIL BUTTON
// ============================================

function emailButton(
  url: string,
  label: string,
  color = "#14675e"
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
<td style="padding:5px 0;">

<table
  role="presentation"
  width="100%"
  cellspacing="0"
  cellpadding="0"
  border="0"
>
<tr>
<td
  align="center"
  bgcolor="${color}"
  style="
    border-radius:6px;
    mso-padding-alt:14px 18px;
  "
>

<a
  href="${escapeHtml(url)}"
  style="
    display:block;
    padding:14px 18px;
    color:#ffffff;
    text-decoration:none;
    font-size:15px;
    line-height:20px;
    font-weight:bold;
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
// APPOINTMENT SUMMARY TABLE
// ============================================

function summaryBox(
  rows: [string, string][]
) {
  return `
<table
  role="presentation"
  width="100%"
  cellspacing="0"
  cellpadding="0"
  border="0"
  bgcolor="#edf6f3"
  style="margin:16px 0;"
>

${rows
  .map(
    ([label, value]) => `
<tr>

<td style="
  padding:12px 16px;
  border-bottom:1px solid #dce7e4;
  color:#536b68;
  font-size:13px;
">
${escapeHtml(label)}
</td>

<td style="
  padding:12px 16px;
  border-bottom:1px solid #dce7e4;
  font-weight:bold;
  color:#243c3a;
  font-size:14px;
">
${escapeHtml(value)}
</td>

</tr>
`
  )
  .join("")}

</table>
`;
}

// ============================================
// PASSWORDLESS PHARMACY APPOINTMENT EMAIL
// ============================================

function pharmacyEmail(
  appUrl: string,
  token: string,
  pharmacyName: string,
  requestedAt: string
): EmailMessage {
  const rsvpUrl =
    `${appUrl}/pharmacy/rsvp#token=${encodeURIComponent(token)}`;

  const acceptUrl =
    `${rsvpUrl}&decision=accept`;

  const declineUrl =
    `${rsvpUrl}&decision=decline`;

  const appointment =
    formatAppointment(requestedAt);

  const subject =
    "New appointment request | PharmacyAppointments";

  const text = [
    "Dear Pharmacy Team,",
    "",
    "A new appointment request requires your response.",
    "",
    `Pharmacy: ${pharmacyName}`,
    `Requested appointment: ${appointment}`,
    "Status: Pending",
    "",
    "No login or password required.",
    "",
    "REVIEW APPOINTMENT:",
    rsvpUrl,
    "",
    "ACCEPT APPOINTMENT:",
    acceptUrl,
    "",
    "DECLINE APPOINTMENT:",
    declineUrl,
    "",
    "Review patient gender, age and requested healthcare services on the private appointment page.",
    "",
    "Confirm your appointment response.",
    "",
    "Decline reason options:",
    ...Object.values(REASONS),
    "",
    "You may suggest another date and time.",
    "",
    "This private link expires at the appointment start time.",
    "Do not forward it.",
    "",
    "Kind regards,",
    "PharmacyAppointments",
  ].join("\n");

  const html = emailLayout(
    "New appointment request",
    `

<p>Dear Pharmacy Team,</p>

<p>
A new appointment request requires your response.
</p>

${summaryBox([
  ["Pharmacy", pharmacyName],
  ["Requested appointment", appointment],
  ["Status", "Pending"],
])}

<p>
Review the patient's recorded gender,
age and requested healthcare services
on the private appointment page.
</p>

<p style="
  color:#14675e;
  font-weight:bold;
">
No login or password required.
</p>

${emailButton(
  rsvpUrl,
  "REVIEW APPOINTMENT",
  "#14675e"
)}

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

<p>
Opening the link does not record a response.
Confirm your decision on the appointment page.
</p>

<p>
If declining, select a reason and optionally
suggest an alternative appointment date and time.
</p>

<p style="
  font-size:13px;
  color:#536b68;
">
If the buttons do not work, copy the
complete private appointment link below
into your browser.
</p>

<p style="
  font-size:12px;
  line-height:18px;
  word-break:break-all;
  overflow-wrap:anywhere;
">

<a href="${escapeHtml(rsvpUrl)}"
   style="color:#14675e;">

${escapeHtml(rsvpUrl)}

</a>

</p>

<p style="
  font-size:12px;
  line-height:18px;
  color:#536b68;
">

<strong>Confidential:</strong>
This private appointment link expires at the
appointment start time. Do not forward it.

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
// PATIENT ACCEPTED / DECLINED EMAIL
// ============================================

function patientEmail(
  appUrl: string,
  booking: {
    pharmacy_id: string;
    status: string;
    requested_at: string;
    decline_reason: string | null;
    suggested_appointment_at: string | null;
  }
): EmailMessage {
  if (
    !["accepted", "declined"].includes(
      booking.status
    )
  ) {
    throw new Error(
      "Appointment decision unavailable."
    );
  }

  const bookingUrl =
    `${appUrl}/book/${encodeURIComponent(booking.pharmacy_id)}`;

  const accepted =
    booking.status === "accepted";

  const heading = accepted
    ? "Appointment confirmed"
    : "Appointment request declined";

  const statusLabel = accepted
    ? "CONFIRMED"
    : "DECLINED";

  const appointment =
    formatAppointment(booking.requested_at);

  const appointmentLabel = accepted
    ? "Confirmed appointment"
    : "Requested appointment";

  const reason =
    !accepted && booking.decline_reason
      ? REASONS[booking.decline_reason] ||
        "Please contact the pharmacy."
      : "";

  const alternative =
    !accepted &&
    booking.suggested_appointment_at &&
    Number.isFinite(
      new Date(
        booking.suggested_appointment_at
      ).getTime()
    )
      ? formatAppointment(
          booking.suggested_appointment_at
        )
      : "";

  const summary = accepted
    ? "Your appointment has been accepted by the pharmacy."
    : "Unfortunately, the pharmacy is unable to accommodate your requested appointment.";

  const instruction = accepted
    ? "Please attend your appointment at the confirmed date and time."
    : alternative
      ? "The suggested alternative is not confirmed. Please submit a new appointment request if it suits you."
      : "Please submit a new appointment request or contact the pharmacy.";

  const buttonLabel = accepted
    ? "VIEW APPOINTMENT DETAILS"
    : "REQUEST ANOTHER APPOINTMENT";

  const subject =
    `${heading} | PharmacyAppointments`;

  const rows: [string, string][] = [
    ["Status", statusLabel],
    [appointmentLabel, appointment],
  ];

  if (reason) {
    rows.push([
      "Reason for declining",
      reason,
    ]);
  }

  if (alternative) {
    rows.push([
      "Suggested alternative",
      alternative,
    ]);
  }

  const text = [
    "Dear Patient,",
    summary,
    ...rows.map(
      ([label, value]) =>
        `${label}: ${value}`
    ),
    instruction,
    bookingUrl,
    "Use your private tracking code on the booking page to check your existing appointment.",
    "Do not share your tracking code.",
    "Kind regards,",
    "PharmacyAppointments",
  ].join("\n\n");

  const html = emailLayout(
    heading,
    `

<p>Dear Patient,</p>

<p>${escapeHtml(summary)}</p>

${summaryBox(rows)}

<p>${escapeHtml(instruction)}</p>

${emailButton(
  bookingUrl,
  buttonLabel,
  accepted ? "#15803d" : "#14675e"
)}

<p>
To check your existing appointment,
enter your private tracking code
on the booking page.
</p>

<p>
If the button does not open, copy
the following link into your browser.
</p>

<p style="word-break:break-all;">
${escapeHtml(bookingUrl)}
</p>

<p style="
  color:#536b68;
  font-size:12px;
">
Keep your private booking code secure.
Do not share it with anyone.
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
// PROCESS NOTIFICATION QUEUE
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
    process.env.PA_NOTIFICATIONS_ENABLED !==
    "true"
  ) {
    return reply({
      success: true,
      enabled: false,
      message:
        "Email notifications are disabled.",
    });
  }

  if (
    process.env.PA_PRIVACY_NOTICE_APPROVED !==
    "true"
  ) {
    return reply(
      {
        success: false,
        error:
          "Privacy notice approval required.",
      },
      503
    );
  }

  let config: ReturnType<
    typeof configuration
  >;

  try {
    config = configuration();
  } catch {
    return reply(
      {
        success: false,
        error:
          "Email or RSVP configuration incomplete.",
      },
      503
    );
  }

  try {
    const supabase = database();

    // ========================================
    // LOAD PENDING EMAIL NOTIFICATIONS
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
          error:
            "Unable to load notification queue.",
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
            "pharmacy_id,status,requested_at,email,decline_reason,suggested_appointment_at"
          )
          .eq(
            "id",
            notification.booking_id
          )
          .maybeSingle();

        if (booking.error || !booking.data) {
          failureReason =
            "Booking lookup failed.";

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

        let email: EmailMessage;

        // ====================================
        // NEW PHARMACY APPOINTMENT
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

          // ==================================
          // VERIFY ACTIVE PHARMACY
          // ==================================

          const pharmacy = await supabase
            .from("pa_pharmacies")
            .select("name")
            .eq(
              "id",
              booking.data.pharmacy_id
            )
            .eq("active", true)
            .eq("services_verified", true)
            .maybeSingle();

          if (
            pharmacy.error ||
            !pharmacy.data
          ) {
            failureReason =
              "Pharmacy unavailable or unverified.";

            throw new Error(failureReason);
          }

          // ==================================
          // GENERATE PASSWORDLESS RSVP TOKEN
          // ==================================

          const token = issueRsvp(
            notification.booking_id,
            booking.data.requested_at,
            recipient
          );

          email = pharmacyEmail(
            config.appUrl,
            token,
            pharmacy.data.name,
            booking.data.requested_at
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

          email = patientEmail(
            config.appUrl,
            booking.data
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
        // RECORD EMAIL SUCCESS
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
          .eq(
            "delivery_status",
            "processing"
          )
          .select("id")
          .maybeSingle();

        if (
          update.error ||
          !update.data
        ) {
          failureReason =
            "Unable to record provider acceptance.";

          throw new Error(failureReason);
        }

        sent++;

      } catch {

        // ====================================
        // AVOID DUPLICATE EMAIL DELIVERY
        // ====================================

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
          .eq(
            "delivery_status",
            "processing"
          )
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
    // RETURN PROCESSING SUMMARY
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
        error:
          "Unable to process notifications.",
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
