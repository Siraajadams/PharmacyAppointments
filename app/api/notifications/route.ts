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

type Notice = {
  id: string;
  booking_id: string;
  recipient_email: string;
  notification_type: string;
  attempts: number;
};

type Email = {
  subject: string;
  text: string;
  html: string;
};

const reasons: Record<string, string> = {
  overbooked: "Pharmacy is overbooked",
  nurse_unavailable: "Nurse not available",
  next_week: "Please reschedule to the following week",
  pharmacist_unavailable: "Pharmacist not available",
  service_unavailable: "Healthcare service unavailable"
};

function reply(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer"
    }
  });
}

function authorized(request: NextRequest) {
  const secret = process.env.CRON_SECRET;

  if (!secret || secret.length < 32) {
    return false;
  }

  const got = Buffer.from(
    request.headers.get("authorization") || ""
  );

  const want = Buffer.from("Bearer " + secret);

  return (
    got.length === want.length &&
    timingSafeEqual(got, want)
  );
}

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
      detectSessionInUrl: false
    },
    global: {
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          cache: "no-store"
        })
    }
  });
}

function configuration() {
  const apiKey = process.env.RESEND_API_KEY || "";
  const from = process.env.PA_EMAIL_FROM || "";
  const appUrl = new URL(process.env.PA_APP_URL || "");

  if (
    !apiKey ||
    !from ||
    (process.env.PA_RSVP_SECRET || "").length < 32 ||
    appUrl.protocol !== "https:" ||
    appUrl.username ||
    appUrl.password
  ) {
    throw new Error("Email or RSVP configuration incomplete.");
  }

  return {
    apiKey,
    from,
    appUrl: appUrl.origin
  };
}

function validEmail(email: string) {
  return (
    email.length <= 254 &&
    /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)
  );
}

function esc(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function format(value: string) {
  return new Date(value).toLocaleString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    dateStyle: "full",
    timeStyle: "short"
  });
}

// ========================================
// EMAIL BUTTON
// ========================================

function button(
  url: string,
  label: string,
  color = "#075e59"
) {
  return `
    <table role="presentation"
      cellpadding="0"
      cellspacing="0"
      border="0"
      align="center"
      style="margin:12px auto">

      <tr>
        <td bgcolor="${color}"
          style="
            border-radius:8px;
            mso-padding-alt:14px 24px;
          ">

          <a href="${esc(url)}"
            target="_blank"
            rel="noopener noreferrer"
            style="
              display:inline-block;
              background:${color};
              color:white;
              font-weight:bold;
              padding:14px 24px;
              text-decoration:underline;
              border-radius:8px;
            ">
            ${esc(label)}
          </a>

        </td>
      </tr>

    </table>
  `;
}

// ========================================
// EMAIL LAYOUT
// ========================================

function layout(
  heading: string,
  content: string
) {
  return `
<!doctype html>
<html lang="en">

<head>
  <meta charset="utf-8">
  <meta name="viewport"
    content="width=device-width, initial-scale=1">
</head>

<body style="
  margin:0;
  background:#f4f8f8;
  color:#263838;
  font-family:Arial,sans-serif;
">

<table role="presentation"
  width="100%"
  cellpadding="0"
  cellspacing="0"
  border="0">

  <tr>
    <td align="center" style="padding:20px 10px">

      <table role="presentation"
        width="600"
        cellpadding="0"
        cellspacing="0"
        border="0"
        bgcolor="#ffffff"
        style="width:100%;max-width:600px">

        <tr>
          <td bgcolor="#075e59"
            style="padding:24px;color:white">

            <h1 style="margin:0;font-size:24px">
              PharmacyAppointments
            </h1>

            <p style="margin-bottom:0;color:#d1fae5">
              Community Pharmacy · South Africa
            </p>

          </td>
        </tr>

        <tr>
          <td style="padding:24px;line-height:1.6">

            <h2 style="color:#075e59">
              ${esc(heading)}
            </h2>

            ${content}

            <p>
              Kind regards,<br>
              <strong>PharmacyAppointments</strong>
            </p>

          </td>
        </tr>

        <tr>
          <td bgcolor="#edf6f4"
            align="center"
            style="
              padding:16px;
              font-size:12px;
              color:#647878;
            ">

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

// ========================================
// PHARMACY APPOINTMENT EMAIL
// ========================================

function pharmacyEmail(
  appUrl: string,
  token: string
): Email {

  const url =
    appUrl +
    "/pharmacy/rsvp#token=" +
    encodeURIComponent(token);

  const accept = url + "&decision=accept";
  const decline = url + "&decision=decline";

  const subject =
    "New appointment request | PharmacyAppointments";

  return {
    subject,

    text: [
      "Dear Pharmacy Team,",
      "",
      "A new appointment request has been received.",
      "Review appointment information on the secure RSVP page.",
      "",
      "Accept: " + accept,
      "Decline: " + decline,
      "View: " + url,
      "",
      "Your response will be recorded only after confirmation.",
      "Decline options: " + Object.values(reasons).join("; "),
      "You may suggest an alternative date and time.",
      "",
      "Do not forward the private link.",
      "It expires at appointment start time."
    ].join("\n"),

    html: layout(
      "New appointment request",
      `
        <p>Dear Pharmacy Team,</p>

        <p>
          A new appointment request has been received.
        </p>

        <p>
          Sign in on the secure page to review
          gender, age and requested healthcare services.
        </p>

        ${button(
          accept,
          "ACCEPT APPOINTMENT",
          "#15803d"
        )}

        ${button(
          decline,
          "DECLINE APPOINTMENT",
          "#b91c1c"
        )}

        ${button(
          url,
          "VIEW APPOINTMENT"
        )}

        <p>
          <strong>
            Your response will only be recorded
            after you confirm it on the secure page.
          </strong>
        </p>

        <div style="
          background:#edf8f5;
          padding:16px;
        ">

          <strong>Decline reason options</strong>

          <ol>
            ${Object.values(reasons)
              .map(r => "<li>" + esc(r) + "</li>")
              .join("")}
          </ol>

          <p>
            You may also suggest an alternative
            date and time.
          </p>

        </div>

        <p>
          Buttons not working?
          Copy the private link into your browser:
        </p>

        <p style="
          word-break:break-all;
          font-size:12px;
        ">
          ${esc(url)}
        </p>

        <p>
          Confidential: the link expires at appointment
          start time. Do not forward.

          Patient identity and clinical information
          are not included in this email.
        </p>
      `
    )
  };
}

// ========================================
// PATIENT CONFIRMATION / DECLINE EMAIL
// ========================================

function patientEmail(
  appUrl: string,
  booking: {
    pharmacy_id: string;
    status: string;
    requested_at: string;
    decline_reason: string | null;
    suggested_appointment_at: string | null;
  }
): Email {

  const url =
    appUrl +
    "/book/" +
    encodeURIComponent(booking.pharmacy_id);

  const accepted =
    booking.status === "accepted";

  const heading = accepted
    ? "Appointment confirmed"
    : "Appointment request declined";

  const summary = accepted
    ? "The pharmacy has accepted your appointment request."
    : "The pharmacy could not accept your appointment request.";

  const date =
    "Requested appointment: " +
    format(booking.requested_at) +
    " (SAST)";

  const reason =
    !accepted && booking.decline_reason
      ? "Reason: " +
        (
          reasons[booking.decline_reason] ||
          "Please contact the pharmacy."
        )
      : "";

  const alternative =
    !accepted && booking.suggested_appointment_at
      ? "Suggested alternative: " +
        format(booking.suggested_appointment_at) +
        " (SAST)"
      : "";

  const instruction = alternative
    ? "The suggested appointment is not confirmed. Please submit a new request if suitable."
    : "";

  return {
    subject:
      heading + " | PharmacyAppointments",

    text: [
      "Dear Patient,",
      heading,
      summary,
      date,
      reason,
      alternative,
      instruction,
      "Check your appointment using your private booking code: " + url,
      "Do not share your private booking code."
    ]
      .filter(Boolean)
      .join("\n\n"),

    html: layout(
      heading,
      `
        <p>Dear Patient,</p>

        <p>${esc(summary)}</p>

        <div style="
          background:#edf8f5;
          padding:16px;
          border-radius:8px;
        ">

          <strong>
            ${
              accepted
                ? "Status: CONFIRMED"
                : "Status: DECLINED"
            }
          </strong>

          <p>${esc(date)}</p>

          ${
            reason
              ? "<p>" + esc(reason) + "</p>"
              : ""
          }

          ${
            alternative
              ? "<p>" +
                esc(alternative) +
                "</p><p>" +
                esc(instruction) +
                "</p>"
              : ""
          }

        </div>

        <p>
          Use your private booking code to review
          your appointment and pharmacy details.
        </p>

        ${button(
          url,
          "CHECK APPOINTMENT STATUS"
        )}

        <p style="word-break:break-all">
          ${esc(url)}
        </p>

        <p>
          Do not share your private booking code.
        </p>
      `
    )
  };
}

// ========================================
// PROCESS EMAIL NOTIFICATION QUEUE
// ========================================

async function processNotifications(
  request: NextRequest
) {

  if (!authorized(request)) {
    return reply({
      success: false,
      error: "Unauthorised."
    }, 401);
  }

  if (
    process.env.PA_NOTIFICATIONS_ENABLED !== "true"
  ) {
    return reply({
      success: true,
      enabled: false
    });
  }

  if (
    process.env.PA_PRIVACY_NOTICE_APPROVED !== "true"
  ) {
    return reply({
      success: false,
      error: "Privacy notice approval required."
    }, 503);
  }

  let config: ReturnType<typeof configuration>;

  try {
    config = configuration();
  } catch {
    return reply({
      success: false,
      error: "Email configuration incomplete."
    }, 503);
  }

  try {

    const db = database();

    const { data, error } = await db
      .from("pa_booking_notifications")
      .select(
        "id,booking_id,recipient_email,notification_type,attempts"
      )
      .eq("delivery_status", "queued")
      .in("notification_type", [
        "new_booking",
        "accepted",
        "declined"
      ])
      .lt("attempts", MAX_ATTEMPTS)
      .order("created_at", {
        ascending: true
      })
      .limit(BATCH_SIZE);

    if (error) {
      return reply({
        success: false,
        error: "Unable to load notification queue."
      }, 503);
    }

    const notices = (data || []) as Notice[];

    let sent = 0;
    let failed = 0;
    let skipped = 0;
    let review_required = 0;

    for (const n of notices) {

      // Claim each notification once to prevent duplicates.

      const claim = await db
        .from("pa_booking_notifications")
        .update({
          delivery_status: "processing",
          attempts: (n.attempts || 0) + 1,
          last_error: null
        })
        .eq("id", n.id)
        .eq("delivery_status", "queued")
        .eq("attempts", n.attempts)
        .select("id")
        .maybeSingle();

      if (claim.error || !claim.data) {
        skipped++;
        continue;
      }

      let deliveryStarted = false;
      let providerAccepted = false;
      let failure = "Notification failed.";

      try {

        const result = await db
          .from("pa_bookings")
          .select(
            "pharmacy_id,status,requested_at,email,decline_reason,suggested_appointment_at"
          )
          .eq("id", n.booking_id)
          .maybeSingle();

        if (result.error || !result.data) {
          failure = "Booking lookup failed.";
          throw new Error(failure);
        }

        const b = result.data;

        const recipient =
          n.recipient_email
            ?.trim()
            .toLowerCase() || "";

        if (!validEmail(recipient)) {
          failure = "Invalid notification recipient.";
          throw new Error(failure);
        }

        let message: Email;

        // New appointment notification to pharmacy.

        if (n.notification_type === "new_booking") {

          const s = await db
            .from("pa_booking_settings")
            .select(
              "booking_enabled,booking_email,email_verified"
            )
            .eq("pharmacy_id", b.pharmacy_id)
            .maybeSingle();

          if (
            s.error ||
            !s.data?.booking_enabled ||
            !s.data.email_verified ||
            recipient !==
              s.data.booking_email?.trim().toLowerCase()
          ) {
            failure = "Pharmacy recipient not verified.";
            throw new Error(failure);
          }

          if (
            b.status !== "pending" ||
            !(new Date(b.requested_at).getTime() > Date.now())
          ) {
            failure =
              "Appointment is no longer pending or has expired.";

            throw new Error(failure);
          }

          message = pharmacyEmail(
            config.appUrl,
            issueRsvp(
              n.booking_id,
              b.requested_at,
              recipient
            )
          );

        } else {

          // Patient acceptance or decline notification.

          if (
            recipient !==
              b.email?.trim().toLowerCase()
          ) {
            failure =
              "Patient recipient does not match booking.";

            throw new Error(failure);
          }

          if (b.status !== n.notification_type) {
            failure =
              "Patient notification no longer applicable.";

            throw new Error(failure);
          }

          message = patientEmail(
            config.appUrl,
            b
          );
        }

        // SEND USING RESEND

        deliveryStarted = true;

        const response = await fetch(
          "https://api.resend.com/emails",
          {
            method: "POST",
            cache: "no-store",
            signal: AbortSignal.timeout(10000),

            headers: {
              Authorization:
                "Bearer " + config.apiKey,

              "Content-Type":
                "application/json",

              "Idempotency-Key":
                "pa-notification-" + n.id
            },

            body: JSON.stringify({
              from: config.from,
              to: [recipient],
              subject: message.subject,
              html: message.html,
              text: message.text
            })
          }
        );

        if (!response.ok) {

          if (
            [400,401,403,404,422,429]
              .includes(response.status)
          ) {
            deliveryStarted = false;
          }

          failure =
            "Email provider HTTP " +
            response.status +
            ".";

          throw new Error(failure);
        }

        providerAccepted = true;

        const confirmation = await response.json();

        if (
          typeof confirmation.id !== "string" ||
          !confirmation.id
        ) {
          failure =
            "Provider confirmation unavailable.";

          throw new Error(failure);
        }

        // Record successful acceptance by Resend.

        const recorded = await db
          .from("pa_booking_notifications")
          .update({
            delivery_status: "sent",
            provider_message_id: confirmation.id,
            sent_at: new Date().toISOString(),
            last_error: null
          })
          .eq("id", n.id)
          .eq("delivery_status", "processing")
          .select("id")
          .maybeSingle();

        if (recorded.error || !recorded.data) {
          failure =
            "Unable to record provider acceptance.";

          throw new Error(failure);
        }

        sent++;

      } catch {

        // Never automatically resend an email when
        // delivery may already have occurred.

        const uncertain =
          deliveryStarted || providerAccepted;

        const update = await db
          .from("pa_booking_notifications")
          .update({
            delivery_status:
              uncertain ? "processing" : "failed",

            last_error:
              uncertain
                ? "Delivery outcome uncertain. Manual reconciliation required."
                : failure
          })
          .eq("id", n.id)
          .eq("delivery_status", "processing")
          .select("id")
          .maybeSingle();

        if (
          uncertain ||
          update.error ||
          !update.data
        ) {
          review_required++;
        } else {
          failed++;
        }

        console.error(
          "Notification unsuccessful:",
          uncertain
            ? "Manual reconciliation required."
            : failure
        );
      }
    }

    return reply({
      success: true,
      enabled: true,
      selected: notices.length,
      sent,
      failed,
      skipped,
      review_required
    });

  } catch {

    console.error("Notification worker failed.");

    return reply({
      success: false,
      error: "Unable to process notifications."
    }, 500);
  }
}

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
