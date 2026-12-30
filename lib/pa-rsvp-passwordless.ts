
========================================================================
README.md
========================================================================

# PharmacyAppointments — password-free RSVP

## Install in this order
1. Run `01-add-gender.sql` in the Supabase SQL Editor. It does not change or infer historic gender values.
2. Review the changed password-free disclosure flow with the privacy responsible party. Limit access to verified pharmacy mailboxes; recipients must not forward links. Do not include analytics/session-recording scripts or request-body logging on the RSVP page/API. Keep the service-role key and RSVP signing secret server-side only.
3. Copy the five matching source files into the existing Next.js project and deploy them together:
   - `lib/pa-rsvp-passwordless.ts` (new helper; leave any older helper used by other routes in place)
   - `app/api/rsvp/route.ts`
   - `app/pharmacy/rsvp/page.tsx`
   - `app/api/notifications/route.ts` (replace the current notifications worker at its actual route if named differently)
   - `app/api/bookings/route.ts` (replace the current bookings route)
4. Verify the booking form sends `gender` as shown in the snippet below; this repository copy was not supplied. Existing forms that omit the field remain compatible, but those requests have no gender recorded.
5. Retain the existing server variables, including `PA_RSVP_SECRET` (strong random secret of at least 32 bytes), `PA_APP_URL`, `PA_EMAIL_FROM`, `RESEND_API_KEY`, `CRON_SECRET`, `PA_NOTIFICATIONS_ENABLED`, `PA_PRIVACY_NOTICE_APPROVED`, Supabase URL/service-role key, and existing live-booking flags. Do not expose these variables to the browser. The new token format rejects old links without changing the secret. If you suspect the existing secret itself has leaked, rotate it and arrange reissuance of affected links.
6. Deploy to production. The notification worker must send a **new email** containing a v2 token. Old emails are deliberately invalid; existing pending requests require fresh links sent via the authorised notification workflow. For a test, create a new appointment using your verified pharmacy and a consenting test participant. Do not reset previously sent outbox rows blindly.
7. Open the new email, select Review / Accept / Decline, check the date, time, age (calculated from DOB), recorded gender and requested services. Confirm response. For a decline, choose a reason and optionally suggest an available future appointment. Check the patient's notification status and email; proposed alternatives are not booked automatically.

## Booking form — add only if the field is missing
The current patient booking form was not included. Add the following to its existing React client component, next to DOB. If it already tracks a gender field, use that state rather than duplicating it.

```tsx
const [gender, setGender] = useState("");
```

```tsx
<label>
  Gender
  <select value={gender} onChange={(e) => setGender(e.target.value)} required>
    <option value="">Select gender</option>
    <option value="female">Female</option>
    <option value="male">Male</option>
    <option value="other">Other</option>
    <option value="prefer_not_to_say">Prefer not to say</option>
  </select>
</label>
```

Include `gender` in the existing create-booking request object, e.g.:

```ts
// Add this property to the existing JSON body; retain all other fields.
gender,
```

The API accepts missing gender for backward compatibility; if your form submits gender as an unexpected value, correct the option values rather than inferring gender from the ID number.

## Design and data handling
- No pharmacy account or password required to view a pending appointment or respond.
- The signed link is a bearer credential tied to the booking ID, appointment timestamp and verified booking email. It expires at the appointment start time. Anyone holding it may view its minimal summary and respond; do not forward or record it.
- Email contains pharmacy, appointment date/time, pending status and response links. Patient gender, age and service details appear only on the private page. No name, full DOB, ID, contact number, medical aid or clinical notes are revealed there.
- New tokens use a domain-separated v2 signature. The response route rejects old tokens. Patient information is not returned after a decision, and the pending-only atomic update avoids duplicate decisions. No changes to the existing database notification or DoseTrack triggers.
- The browser removes the token from the visible URL after reading it. Reload requires opening the original email link.
- Patient notification delivery status reflects acceptance by the email provider, not confirmed inbox receipt.
- The replacement files were checked with TypeScript transpilation (syntax) and the token was tested for tampering, expiry, changed recipient, changed booking and legacy-token rejection. The live repository, production database, email provider and full build were not available for end-to-end validation.


========================================================================
01-add-gender.sql
========================================================================

-- Run in Supabase SQL Editor before deployment. Existing bookings are retained.
ALTER TABLE public.pa_bookings
ADD COLUMN IF NOT EXISTS gender text
CHECK (gender IS NULL OR gender IN ('male','female','other','prefer_not_to_say'));


========================================================================
lib/pa-rsvp-passwordless.ts
========================================================================

import { createHmac, timingSafeEqual } from "node:crypto";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const version = "v2";

type Token = { id: string; expires: number; signature: string };

function secret() {
  const key = process.env.PA_RSVP_SECRET || "";
  if (Buffer.byteLength(key) < 32) throw new Error("RSVP secret unavailable.");
  return key;
}

function signature(id: string, expires: number, email: string, appointment: string) {
  const requestedAt = new Date(appointment).toISOString();
  const message = JSON.stringify([
    "pharmacy-appointments-passwordless-v2",
    id.toLowerCase(),
    expires,
    email.trim().toLowerCase(),
    requestedAt,
  ]);
  return createHmac("sha256", secret()).update(message).digest("hex");
}

// Only the verified pharmacy's email address receives this link.
// Do not accept old, response-only tokens for password-free details.
export function issueRsvp(id: string, appointment: string, email: string) {
  const expires = Math.floor(new Date(appointment).getTime() / 1000);
  if (!uuid.test(id) || !Number.isSafeInteger(expires) ||
      expires <= Math.floor(Date.now() / 1000) || !email.trim()) {
    throw new Error("Invalid RSVP appointment.");
  }
  return [version, id.toLowerCase(), expires, signature(id, expires, email, appointment)].join(".");
}

export function parseRsvp(value: unknown): Token | null {
  if (typeof value !== "string" || value.length > 160) return null;
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const [v, id, expiration, sig] = parts;
  if (v !== version || !uuid.test(id) || !/^\d{1,12}$/.test(expiration) ||
      !/^[0-9a-f]{64}$/.test(sig)) return null;
  const expires = Number(expiration);
  if (!Number.isSafeInteger(expires) || expires <= Math.floor(Date.now() / 1000)) return null;
  return { id: id.toLowerCase(), expires, signature: sig };
}

export function verifyRsvp(token: Token, email: string, appointment: string) {
  try {
    const expires = Math.floor(new Date(appointment).getTime() / 1000);
    if (token.expires !== expires || token.expires <= Math.floor(Date.now() / 1000)) return false;
    const expected = Buffer.from(signature(token.id, token.expires, email, appointment), "hex");
    const received = Buffer.from(token.signature, "hex");
    return received.length === expected.length && timingSafeEqual(received, expected);
  } catch { return false; }
}


========================================================================
app/api/rsvp/route.ts
========================================================================

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { parseRsvp, verifyRsvp } from "../../../lib/pa-rsvp-passwordless";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reasons = [
  "overbooked", "nurse_unavailable", "next_week",
  "pharmacist_unavailable", "service_unavailable"
];

const genderLabels: Record<string, string> = {
  male: "Male", female: "Female",
  other: "Other", prefer_not_to_say: "Prefer not to say"
};

function reply(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store, private, max-age=0",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "Referrer-Policy": "no-referrer"
    }
  });
}

function ageFromDob(dob: unknown): number | null {
  if (typeof dob !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const d = new Date(dob + "T00:00:00Z");
  const today = new Date(Date.now() + 7200000)
    .toISOString().slice(0, 10);
  if (!Number.isFinite(d.getTime()) ||
      d.toISOString().slice(0, 10) !== dob || dob > today) return null;
  const age = Number(today.slice(0, 4)) - Number(dob.slice(0, 4)) -
    (today.slice(5) < dob.slice(5) ? 1 : 0);
  return age >= 0 ? age : null;
}

export async function POST(request: NextRequest) {
  try {
    const raw = await request.text();
    if (raw.length > 4096) return reply({ error: "Invalid request." }, 400);

    let body;
    try { body = JSON.parse(raw); }
    catch { return reply({ error: "Invalid request." }, 400); }

    if (!body || typeof body !== "object" ||
        !["view", "accept", "decline"].includes(body.action)) {
      return reply({ error: "Invalid request." }, 400);
    }

    const token = parseRsvp(body.token);
    if (!token) return reply({ error: "Invalid or expired appointment link." }, 403);

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!url || !key || process.env.PA_PRIVACY_NOTICE_APPROVED !== "true") {
      return reply({ error: "Appointment response unavailable." }, 503);
    }

    const db = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) }
    });

    const booking = await db.from("pa_bookings")
      .select("id,pharmacy_id,status,requested_at,decline_reason,suggested_appointment_at")
      .eq("id", token.id).maybeSingle();

    if (booking.error) return reply({ error: "Unable to load appointment." }, 503);
    if (!booking.data) return reply({ error: "Invalid or expired appointment link." }, 403);
    const b = booking.data;

    const [settings, pharmacy] = await Promise.all([
      db.from("pa_booking_settings")
        .select("booking_enabled,email_verified,booking_email")
        .eq("pharmacy_id", b.pharmacy_id).maybeSingle(),
      db.from("pa_pharmacies").select("name")
        .eq("id", b.pharmacy_id).eq("active", true)
        .eq("services_verified", true).maybeSingle()
    ]);

    if (settings.error || pharmacy.error) {
      return reply({ error: "Unable to verify pharmacy." }, 503);
    }

    const email = settings.data?.booking_email;
    if (!settings.data?.booking_enabled ||
        !settings.data.email_verified || !email || !pharmacy.data ||
        !verifyRsvp(token, email, b.requested_at)) {
      return reply({ error: "Invalid or no longer authorised appointment link." }, 403);
    }

    const pharmacyName = pharmacy.data.name;

    async function notificationStatus(status: string) {
      if (status !== "accepted" && status !== "declined") return null;
      const result = await db.from("pa_booking_notifications")
        .select("delivery_status,sent_at")
        .eq("booking_id", b.id).eq("notification_type", status)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (result.error) return { status: "unknown", sent_at: null };
      return {
        status: result.data?.delivery_status || "not_queued",
        sent_at: result.data?.sent_at || null
      };
    }

    if (body.action === "view") {
      let patient_details: { gender: string; age: number | null; services: string[] } | null = null;
      const details_locked = false;
      let details_error = false;

      // A valid, unexpired v2 signature authorises only this request.
      // Return a minimal, non-identifying summary while pending.
      if (b.status === "pending") {
        const patient = await db.from("pa_bookings")
          .select("gender,date_of_birth,services")
          .eq("id", b.id).eq("status", "pending")
          .eq("requested_at", b.requested_at).maybeSingle();
        if (patient.error || !patient.data) {
          details_error = true;
        } else {
          const gender = typeof patient.data.gender === "string"
            ? patient.data.gender.toLowerCase().trim() : "";
          patient_details = {
            gender: genderLabels[gender] || "Not recorded",
            age: ageFromDob(patient.data.date_of_birth),
            services: Array.isArray(patient.data.services)
              ? patient.data.services.filter((s: unknown): s is string => typeof s === "string")
              : []
          };
        }
      }

      return reply({
        success: true,
        booking: {
          pharmacy_name: pharmacyName,
          status: b.status,
          requested_at: b.requested_at,
          decline_reason: b.decline_reason,
          suggested_appointment_at: b.suggested_appointment_at,
          patient_details,
          details_locked,
          details_error,
          patient_notification: await notificationStatus(b.status)
        }
      });
    }

    if (b.status !== "pending") {
      return reply({ error: "This appointment has already been answered." }, 409);
    }

    let reason: string | null = null;
    let suggested: string | null = null;

    if (body.action === "decline") {
      if (typeof body.reason !== "string" || !reasons.includes(body.reason)) {
        return reply({ error: "Select a valid decline reason." }, 400);
      }
      reason = body.reason;

      if (body.date || body.time) {
        const { date, time } = body;
        if (typeof date !== "string" || typeof time !== "string" ||
            !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
            !/^([01]\d|2[0-3]):(00|30)$/.test(time)) {
          return reply({ error: "Select a valid alternative date and time." }, 400);
        }

        const check = new Date(date + "T00:00:00Z");
        const at = new Date(date + "T" + time + ":00+02:00");
        if (!Number.isFinite(check.getTime()) ||
            check.toISOString().slice(0, 10) !== date ||
            !Number.isFinite(at.getTime()) ||
            at.getTime() < Date.now() + 3600000) {
          return reply({ error: "Choose a future alternative at least one hour ahead." }, 400);
        }

        const slots = await db.rpc("pa_available_slots", {
          p_pharmacy_id: b.pharmacy_id, p_date: date
        });
        if (slots.error) return reply({ error: "Unable to check availability." }, 503);
        if (!(slots.data || []).some((row: { slot_time: string }) => row.slot_time === time)) {
          return reply({ error: "That alternative is not available." }, 409);
        }
        suggested = at.toISOString();
      }
    }

    // Existing database trigger pa_booking_email_trigger does the queuing.
    // The DoseTrack trigger remains intact. Do not insert another email row.
    const updated = await db.from("pa_bookings").update({
      status: body.action === "accept" ? "accepted" : "declined",
      decline_reason: reason,
      suggested_appointment_at: suggested
    }).eq("id", b.id).eq("status", "pending")
      .eq("requested_at", b.requested_at)
      .gt("requested_at", new Date().toISOString())
      .select("status,requested_at,decline_reason,suggested_appointment_at")
      .maybeSingle();

    if (updated.error) {
      console.error("RSVP update failed:", updated.error.code);
      return reply({ error: "Unable to save response. Please contact support." }, 503);
    }
    if (!updated.data) return reply({ error: "Request expired or already answered." }, 409);

    return reply({
      success: true,
      booking: {
        pharmacy_name: pharmacyName,
        ...updated.data,
        patient_details: null,
        details_locked: false,
        details_error: false,
        patient_notification: await notificationStatus(updated.data.status)
      }
    });
  } catch {
    console.error("RSVP processing failed.");
    return reply({ error: "Appointment response unavailable." }, 503);
  }
}


========================================================================
app/pharmacy/rsvp/page.tsx
========================================================================

"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

const reasons: Record<string, string> = {
  overbooked: "Pharmacy is overbooked",
  nurse_unavailable: "Nurse not available",
  next_week: "Please reschedule to the following week",
  pharmacist_unavailable: "Pharmacist not available",
  service_unavailable: "Healthcare service unavailable"
};
const serviceNames: Record<string, string> = {
  family_planning: "Family planning",
  immunisations: "Immunisations",
  hiv_prep_pep: "HIV prevention (PrEP / PEP)",
  hpv_screening: "HPV screening"
};

type Booking = {
  pharmacy_name: string;
  status: string;
  requested_at: string;
  decline_reason: string | null;
  suggested_appointment_at: string | null;
  patient_details: { gender: string; age: number | null; services: string[] } | null;
  details_locked: boolean;
  details_error: boolean;
  patient_notification: { status: string; sent_at: string | null } | null;
};

const format = (value: string) => new Date(value).toLocaleString("en-ZA", {
  timeZone: "Africa/Johannesburg", dateStyle: "full", timeStyle: "short"
});

async function requestRsvp(payload: object): Promise<Booking> {
  const headers = { "Content-Type": "application/json" };
  const response = await fetch("/api/rsvp", {
    method: "POST", headers, body: JSON.stringify(payload), cache: "no-store"
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "Unable to process appointment.");
  return body.booking;
}

const mailStatus: Record<string, string> = {
  queued: "Patient email queued for sending.",
  processing: "Patient email is being processed. Delivery may require review.",
  sent: "Patient email sent to the email provider.",
  failed: "Patient email failed. Please contact support.",
  not_queued: "No patient email is queued. Check the booking email address.",
  unknown: "Patient email status is temporarily unavailable."
};

export default function RsvpPage() {
  const [token, setToken] = useState("");
  const initialLink = useRef<{ token: string; decision: string | null } | null>(null);
  const [booking, setBooking] = useState<Booking | null>(null);
  const [decision, setDecision] = useState<"accept" | "decline" | "">("");
  const [reason, setReason] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    if (!initialLink.current) initialLink.current = {
      token: params.get("token") || "", decision: params.get("decision")
    };
    const { token: value, decision: chosen } = initialLink.current;
    setToken(value);
    // Do not retain the private token in the visible address/history.
    if (value) window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    if (chosen === "accept" || chosen === "decline") setDecision(chosen);
    let active = true;
    if (!value) {
      setError("Open the original appointment email link.");
      setBusy(false);
      return;
    }
    requestRsvp({ action: "view", token: value })
      .then(data => { if (active) setBooking(data); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Unable to load."); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);

  // Poll the saved response, not the response button.
  // This never creates or sends additional notifications.
  const bookingStatus = booking?.status;
  const notification = booking?.patient_notification?.status;

  useEffect(() => {
    if (!token || !["accepted", "declined"].includes(bookingStatus || "") ||
        !["queued", "processing", "not_queued", "unknown"].includes(notification || "")) return;

    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let count = 0;
    const refresh = async () => {
      count++;
      try {
        const data = await requestRsvp({ action: "view", token });
        if (!active) return;
        setBooking(data);
        if (["sent", "failed"].includes(data.patient_notification?.status || "")) return;
      } catch { /* manual refresh still available */ }
      if (active && count < 12) timer = setTimeout(refresh, 10000);
    };
    timer = setTimeout(refresh, 10000);
    return () => { active = false; clearTimeout(timer); };
  }, [token, bookingStatus, notification]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !decision || !booking?.patient_details) return;
    setBusy(true);
    setError("");
    try {
      setBooking(await requestRsvp({
        token, action: decision, reason: decision === "decline" ? reason : null,
        date: decision === "decline" ? date : null, time: decision === "decline" ? time : null
      }));
      setDecision("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save response.");
    } finally { setBusy(false); }
  }

  async function refresh() {
    setError("");
    setBusy(true);
    try { setBooking(await requestRsvp({ action: "view", token })); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to refresh."); }
    finally { setBusy(false); }
  }

  return (
    <main className="rsvp">
      <div className="brand">
        <h1>PharmacyAppointments</h1>
        <p>Community Pharmacy · South Africa</p>
      </div>
      <section className="panel">
        <h2>Appointment request</h2>
        {busy && !booking && <p>Loading appointment...</p>}
        {booking && <>
          <h3>{booking.pharmacy_name}</h3>
          <p className="center"><strong>Requested appointment</strong><br />{format(booking.requested_at)} (SAST)</p>
          <p className="status">Status: {booking.status.toUpperCase()}</p>

          {booking.status === "pending" ? <>
            <div className="details">
              <h3>Patient appointment information</h3>
              {booking.patient_details ? <dl>
                <dt>Gender</dt><dd>{booking.patient_details.gender}</dd>
                <dt>Age</dt><dd>{booking.patient_details.age === null
                  ? "Not recorded" : booking.patient_details.age + " years"}</dd>
                <dt>Requested healthcare service(s)</dt>
                <dd>{booking.patient_details.services.length
                  ? booking.patient_details.services.map(s => serviceNames[s] || s.replace(/_/g, " ")).join(", ")
                  : "Not recorded"}</dd>
              </dl> : <>
                <p role="alert">{booking.details_error ? "Patient details could not be loaded." : "Patient details unavailable."}</p>
                <button type="button" className="full" disabled={busy} onClick={refresh}>Reload appointment details</button>
              </>}
            </div>
            <form onSubmit={submit}>
              <p>Select your response to the appointment request.</p>
              <div className="choices">
                <button type="button" className="accept" aria-pressed={decision === "accept"}
                  disabled={busy || !booking.patient_details} onClick={() => setDecision("accept")}>✓ Accept</button>
                <button type="button" className="decline" aria-pressed={decision === "decline"}
                  disabled={busy || !booking.patient_details} onClick={() => setDecision("decline")}>✕ Decline</button>
              </div>
              {decision === "decline" && <>
                <label>Reason for declining *
                  <select required value={reason} onChange={e => setReason(e.target.value)}>
                    <option value="">Select decline reason</option>
                    {Object.entries(reasons).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                <label>Suggested alternative date (optional)
                  <input type="date" value={date} onChange={e => {
                    setDate(e.target.value); if (!e.target.value) setTime("");
                  }} />
                </label>
                {date && <label>Suggested time (SAST)
                  <input type="time" step={1800} required value={time}
                    onChange={e => setTime(e.target.value)} />
                </label>}
                <small>An alternative is a suggestion only. Patient must request it separately.</small>
              </>}
              <button className="primary full" type="submit" disabled={
                busy || !booking.patient_details || !decision || (decision === "decline" && (!reason || (!!date && !time)))
              }>{busy ? "Saving..." : decision === "accept" ? "Confirm acceptance" : decision === "decline" ? "Confirm decline" : "Confirm response"}</button>
            </form>
          </> : <>
            <p className="success">Your appointment response has been recorded.</p>
            {booking.decline_reason && <p>Reason: {reasons[booking.decline_reason] || "Contact pharmacy"}</p>}
            {booking.suggested_appointment_at && <p>Suggested alternative: {format(booking.suggested_appointment_at)}</p>}
            {booking.patient_notification && <div className="details">
              <strong>Patient notification</strong>
              <p role="status">{mailStatus[booking.patient_notification.status] || "Email status unavailable."}</p>
              {booking.patient_notification.status === "sent" && booking.patient_notification.sent_at &&
                <small>Sent: {format(booking.patient_notification.sent_at)}. Inbox receipt is not confirmed here.</small>}
              <button type="button" className="full" disabled={busy} onClick={refresh}>Refresh email status</button>
            </div>}
          </>}
        </>}
        {error && <p className="error" role="alert">{error}</p>}
        <small>Confidential: this private link is for the receiving pharmacy only. Do not forward it. If you reload this page, reopen the original email link.</small>
      </section>
      <style jsx>{`
        .rsvp { position:relative; isolation:isolate; width:100%; max-width:680px; margin:24px auto; padding:16px; color:#203b39; font-family:Arial,sans-serif; box-sizing:border-box; }
        .brand { position:static !important; inset:auto !important; width:auto; height:auto; background:#14675e; color:white; border-radius:14px; padding:24px; }
        .brand h1 { font-size:26px; margin:0; overflow-wrap:anywhere; }
        .brand p { color:#e5f5f2; margin:8px 0 0; }
        .panel { position:static !important; background:white; border:1px solid #d9e6e3; border-radius:14px; padding:24px; margin-top:18px; }
        h2,.panel>h3,.center,.status { text-align:center; }
        h2 { font-size:22px; margin:0 0 16px; }
        .center { line-height:1.65; }
        .status,.details { background:#edf6f3; padding:16px; border-radius:8px; }
        .status { font-weight:bold; }
        .details { margin:18px 0; overflow-wrap:anywhere; }
        .details h3 { margin:0 0 12px; }
        dl { display:grid; grid-template-columns:minmax(95px,1fr) minmax(0,2fr); gap:12px; margin:0; }
        dt { font-weight:600; color:#536b68; } dd { margin:0; font-weight:600; }
        .choices { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
        button { padding:14px; border:1px solid #14675e; border-radius:9px; font:inherit; font-weight:600; cursor:pointer; color:#14675e; background:white; }
        .decline { color:#a52d2d; border-color:#a52d2d; }
        .accept[aria-pressed=true],.primary { background:#14675e; color:white; }
        .decline[aria-pressed=true] { background:#a52d2d; color:white; }
        .full { width:100%; margin:14px 0; } button:disabled { opacity:.5; cursor:not-allowed; }
        label { display:block; margin-top:16px; font-weight:600; }
        input,select { width:100%; box-sizing:border-box; padding:12px; margin-top:8px; border:1px solid #bfd3cf; border-radius:8px; background:white; color:#203b39; font:inherit; }
        small { display:block; margin-top:12px; line-height:1.5; color:#536b68; }
        .error { background:#fff0ef; color:#922c24; padding:12px; border-radius:8px; }
        .success { background:#e4f4ef; color:#14675e; padding:16px; border-radius:8px; font-weight:bold; }
        @media(max-width:480px) { .panel { padding:16px; } .brand { padding:18px; } .brand h1 { font-size:22px; } }
      `}</style>
    </main>
  );
}


========================================================================
app/api/notifications/route.ts
========================================================================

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
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function configuration() {
  const apiKey = process.env.RESEND_API_KEY || "";
  const from = process.env.PA_EMAIL_FROM || "";
  const appUrl = process.env.PA_APP_URL || "";
  const rsvpSecret = process.env.PA_RSVP_SECRET || "";
  if (!apiKey || !from || !appUrl || Buffer.byteLength(rsvpSecret) < 32) {
    throw new Error("Email or RSVP configuration incomplete.");
  }
  const url = new URL(appUrl);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("Invalid application URL.");
  }
  return { apiKey, from, appUrl: url.origin };
}

function formatAppointment(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Not available";
  return date.toLocaleString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    dateStyle: "full",
    timeStyle: "short",
  }) + " (SAST)";
}

// Tables and inline CSS support Outlook desktop, Gmail and mobile clients.
function emailLayout(heading: string, content: string) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(heading)}</title></head>
<body style="margin:0;padding:0;background:#f2f6f5;color:#243c3a;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f2f6f5;">
<tr><td align="center" style="padding:24px 12px;">
<!--[if mso]><table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background:#ffffff;border:1px solid #dce7e4;">
<tr><td bgcolor="#14675e" style="padding:24px;color:#ffffff;">
  <div style="font-size:24px;line-height:30px;font-weight:bold;color:#ffffff;">PharmacyAppointments</div>
  <div style="font-size:13px;line-height:20px;color:#e5f5f2;padding-top:6px;">Community Pharmacy &middot; South Africa</div>
</td></tr>
<tr><td style="padding:24px;font-size:15px;line-height:23px;color:#243c3a;">
  <h1 style="margin:0 0 18px;font-size:23px;line-height:29px;color:#164b45;">${escapeHtml(heading)}</h1>
  ${content}
  <p style="margin:24px 0 0;">Kind regards,<br><strong>PharmacyAppointments</strong></p>
</td></tr>
<tr><td bgcolor="#eaf2f0" style="padding:16px 24px;font-size:12px;line-height:18px;color:#536b68;">Automated appointment notification &middot; Confidential</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
}

function emailButton(url: string, label: string, color = "#14675e") {
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 10px;">
<tr><td align="center" bgcolor="${color}" style="border-radius:6px;mso-padding-alt:14px 18px;">
<a href="${escapeHtml(url)}" style="display:block;padding:14px 18px;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;line-height:20px;">${escapeHtml(label)}</a>
</td></tr></table>`;
}

function summaryBox(rows: [string, string][]) {
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#edf6f3;margin:16px 0;">
${rows.map(([label,value]) => `<tr><td style="padding:12px 16px;border-bottom:1px solid #dce7e4;color:#536b68;font-size:13px;">${escapeHtml(label)}</td><td style="padding:12px 16px;border-bottom:1px solid #dce7e4;font-weight:bold;color:#243c3a;font-size:14px;">${escapeHtml(value)}</td></tr>`).join("")}
</table>`;
}

function pharmacyEmail(appUrl: string, token: string, pharmacyName: string, requestedAt: string): EmailMessage {
  const rsvpUrl = `${appUrl}/pharmacy/rsvp#token=${encodeURIComponent(token)}`;
  const acceptUrl = rsvpUrl + "&decision=accept";
  const declineUrl = rsvpUrl + "&decision=decline";
  const appointment = formatAppointment(requestedAt);
  const subject = "New appointment request | PharmacyAppointments";
  const text = [
    "Dear Pharmacy Team,", "", "A new appointment request requires your response.", "",
    "Pharmacy: " + pharmacyName, "Requested appointment: " + appointment, "Status: Pending", "",
    "Review appointment (no login required):", rsvpUrl, "",
    "Accept appointment:", acceptUrl, "", "Decline appointment:", declineUrl, "",
    "On the secure page, review the patient's recorded gender, age and requested services.",
    "Confirm your decision. If declining, select a reason and optionally suggest another date and time.",
    "This private link expires at the appointment start time. Do not forward it.",
    "", "Kind regards,", "PharmacyAppointments"
  ].join("\n");
  const html = emailLayout("New appointment request", `
<p style="margin:0 0 12px;">Dear Pharmacy Team,</p>
<p style="margin:0 0 12px;">A new appointment request requires your response.</p>
${summaryBox([["Pharmacy", pharmacyName], ["Requested appointment", appointment], ["Status", "Pending"]])}
<p style="margin:18px 0 14px;">Review the patient's recorded gender, age and requested healthcare services on the private appointment page. <strong>No account or password is required.</strong></p>
${emailButton(rsvpUrl, "REVIEW APPOINTMENT")}
${emailButton(acceptUrl, "ACCEPT APPOINTMENT", "#15803d")}
${emailButton(declineUrl, "DECLINE APPOINTMENT", "#b91c1c")}
<p style="margin:16px 0 10px;">Opening a link does not record a decision. Confirm your response on the page. If declining, select a reason and optionally propose a different date and time.</p>
<p style="margin:16px 0 6px;font-size:13px;color:#536b68;">If a button does not work, copy the complete private review link:</p>
<p style="margin:0 0 14px;font-size:12px;line-height:18px;word-break:break-all;overflow-wrap:anywhere;"><a href="${escapeHtml(rsvpUrl)}" style="color:#14675e;">${escapeHtml(rsvpUrl)}</a></p>
<p style="font-size:12px;line-height:18px;color:#536b68;">Confidential. This appointment-specific link expires at the appointment start time. Do not forward it.</p>`);
  return { subject, text, html };
}

const reasonLabels: Record<string, string> = {
  overbooked: "Pharmacy is overbooked",
  nurse_unavailable: "Nurse not available",
  next_week: "Please reschedule to the following week",
  pharmacist_unavailable: "Pharmacist not available",
  service_unavailable: "Healthcare service unavailable",
};

function patientEmail(appUrl: string, booking: {
  pharmacy_id: string; status: string; requested_at: string;
  decline_reason: string | null; suggested_appointment_at: string | null;
}): EmailMessage {
  if (!["accepted", "declined"].includes(booking.status)) throw new Error("Appointment decision unavailable.");
  const accepted = booking.status === "accepted";
  const heading = accepted ? "Appointment confirmed" : "Appointment request declined";
  const bookingUrl = `${appUrl}/book/${encodeURIComponent(booking.pharmacy_id)}`;
  const appointment = formatAppointment(booking.requested_at);
  const reason = !accepted && booking.decline_reason ? reasonLabels[booking.decline_reason] || "Please contact the pharmacy." : "";
  const alternative = !accepted && booking.suggested_appointment_at ? formatAppointment(booking.suggested_appointment_at) : "";
  const summary = accepted ? "Your appointment has been accepted by the pharmacy." : "The pharmacy is unable to accommodate your requested appointment.";
  const instruction = accepted ? "Please attend your appointment at the confirmed date and time." : alternative
    ? "The suggested alternative is not confirmed. Please submit a new appointment request if it suits you."
    : "Please submit a new appointment request or contact the pharmacy.";
  const rows: [string, string][] = [[accepted ? "Confirmed appointment" : "Requested appointment", appointment]];
  if (reason) rows.push(["Reason", reason]);
  if (alternative) rows.push(["Suggested alternative", alternative]);
  const text = ["Dear Patient,", summary, ...rows.map(([k,v]) => k + ": " + v), instruction,
    bookingUrl, "Use your private tracking code on the booking page to check your existing appointment.", "Kind regards,", "PharmacyAppointments"].join("\n\n");
  const html = emailLayout(heading, `
<p style="margin:0 0 12px;">Dear Patient,</p>
<p style="margin:0 0 12px;">${escapeHtml(summary)}</p>
${summaryBox(rows)}
<p style="margin:0 0 18px;">${escapeHtml(instruction)}</p>
${emailButton(bookingUrl, accepted ? "VIEW APPOINTMENT DETAILS" : "REQUEST ANOTHER APPOINTMENT")}
<p style="font-size:13px;color:#536b68;">Use your private tracking code on the booking page to check your existing appointment. Do not share your code.</p>`);
  return { subject: heading + " | PharmacyAppointments", text, html };
}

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
"pharmacy_id,status,requested_at,email,decline_reason,suggested_appointment_at"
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
// Require a currently active, service-verified pharmacy before sending.
const pharmacy = await supabase.from("pa_pharmacies")
  .select("name").eq("id", booking.data.pharmacy_id)
  .eq("active", true).eq("services_verified", true).maybeSingle();
if (pharmacy.error || !pharmacy.data) {
  failureReason = "Pharmacy lookup failed or pharmacy unavailable.";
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
// Never disclose clinical details,
// identity information or tracking codes.
email = patientEmail(
config.appUrl,
booking.data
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


========================================================================
app/api/bookings/route.ts
========================================================================

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const SERVICES = [
  "family_planning",
  "immunisations",
  "hiv_prep_pep",
  "hpv_screening",
];

// ============================================
// BOOKING ERROR
// ============================================

class BookingError extends Error {
  constructor(
    message: string,
    public status: number = 400
  ) {
    super(message);
  }
}

// ============================================
// STANDARD API RESPONSE
// ============================================

function reply(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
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
    console.error("Booking database configuration incomplete.");

    throw new BookingError(
      "Booking system configuration incomplete.",
      503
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
// PRODUCTION-ONLY LIVE BOOKING ACTIVATION
// ============================================

function liveEnabled(pharmacyId: string) {
  if (process.env.PA_BOOKING_MODE?.trim() !== "live") {
    return false;
  }

  if (process.env.VERCEL_ENV !== "production") {
    return false;
  }

  const approvedPharmacies = (
    process.env.PA_PRODUCTION_LIVE_PHARMACIES || ""
  )
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

  return approvedPharmacies.includes(pharmacyId);
}

// ============================================
// PRIVACY NOTICE WITH DIAGNOSTICS
// ============================================

function privacyNotice() {
  const requiredVariables = [
    "PA_RESPONSIBLE_PARTY_NAME",
    "PA_RESPONSIBLE_PARTY_ADDRESS",
    "PA_PRIVACY_CONTACT_EMAIL",
    "PA_RETENTION_POLICY",
    "PA_DATA_TRANSFER_NOTICE",
    "PA_PRIVACY_NOTICE_URL",
  ];

  const missing = requiredVariables.filter(
    (name) => !process.env[name]?.trim()
  );

  const approved =
    process.env.PA_PRIVACY_NOTICE_APPROVED === "true";

  if (missing.length > 0) {
    console.warn(
      "[BOOKING CONFIG] Missing privacy variables:",
      missing.join(", ")
    );
  }

  if (!approved) {
    console.warn(
      "[BOOKING CONFIG] PA_PRIVACY_NOTICE_APPROVED is not set to true."
    );
  }

  if (missing.length > 0 || !approved) {
    return null;
  }

  const value =
    process.env.PA_PRIVACY_NOTICE_URL?.trim() || "";

  try {
    const url = new URL(value);

    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password
    ) {
      console.warn(
        "[BOOKING CONFIG] Invalid privacy notice URL."
      );

      return null;
    }

    console.info(
      "[BOOKING CONFIG] Privacy configuration validated successfully."
    );

    return url.toString();
  } catch {
    console.warn(
      "[BOOKING CONFIG] Privacy notice URL could not be parsed."
    );

    return null;
  }
}

// ============================================
// SOUTH AFRICAN DATE
// ============================================

function todaySA() {
  return new Date(
    Date.now() + 2 * 60 * 60 * 1000
  ).toISOString().slice(0, 10);
}

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(value + "T00:00:00Z");

  return (
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

// ============================================
// SOUTH AFRICAN ID VALIDATION
// ============================================

function validSAID(id: string, dob: string) {
  if (!/^\d{13}$/.test(id)) {
    return false;
  }

  if (!validDate(dob) || dob > todaySA()) {
    return false;
  }

  const prefix = dob
    .slice(2)
    .replace(/-/g, "");

  if (id.slice(0, 6) !== prefix) {
    return false;
  }

  let total = 0;

  for (let i = 0; i < id.length; i++) {
    let digit = Number(id[i]);

    if (i % 2 === 1) {
      digit *= 2;

      if (digit > 9) {
        digit -= 9;
      }
    }

    total += digit;
  }

  return total % 10 === 0;
}

// ============================================
// FORM FIELD VALIDATION
// ============================================

function field(
  body: Record<string, unknown>,
  key: string,
  max = 200
): string {
  const value = body[key];

  if (value == null) {
    return "";
  }

  if (typeof value !== "string") {
    throw new BookingError("Invalid form field.");
  }

  const cleaned = value.trim();

  if (cleaned.length > max) {
    throw new BookingError("Form field is too long.");
  }

  return cleaned;
}

// ============================================
// PRIVATE BOOKING TRACKING CODE
// ============================================

function tokenHash(token: string) {
  if (!/^[a-f0-9]{64}$/.test(token)) {
    throw new BookingError(
      "Invalid private booking code."
    );
  }

  return createHash("sha256")
    .update(token)
    .digest("hex");
}

// ============================================
// SAFE ERROR HANDLING
// ============================================

function handleError(error: unknown) {
  if (error instanceof BookingError) {
    return reply(
      {
        success: false,
        error: error.message,
      },
      error.status
    );
  }

  // Never log patient identity or medical data.
  console.error("Appointment API failed.");

  return reply(
    {
      success: false,
      error: "Unable to process the appointment.",
    },
    500
  );
}

// ============================================
// GET: LOAD BOOKING FORM
// ============================================

export async function GET(request: NextRequest) {
  try {
    const pharmacyId =
      request.nextUrl.searchParams
        .get("pharmacy_id")
        ?.trim();

    if (!pharmacyId || pharmacyId.length > 100) {
      throw new BookingError("Select a pharmacy.");
    }

    const supabase = database();

    const [pharmacy, settings, schemes] =
      await Promise.all([
        supabase
          .from("pa_pharmacies")
          .select("id,name,address,services")
          .eq("id", pharmacyId)
          .eq("active", true)
          .eq("services_verified", true)
          .maybeSingle(),

        supabase
          .from("pa_booking_settings")
          .select("booking_enabled,email_verified")
          .eq("pharmacy_id", pharmacyId)
          .maybeSingle(),

        supabase
          .from("pa_medical_schemes")
          .select(
            "code,name,effective_from,effective_to"
          )
          .eq("active", true)
          .order("name"),
      ]);

    if (
      pharmacy.error ||
      settings.error ||
      schemes.error
    ) {
      console.error(
        "[BOOKING CONFIG] Unable to load booking information."
      );

      throw new BookingError(
        "Unable to load booking information.",
        503
      );
    }

    if (!pharmacy.data) {
      throw new BookingError(
        "Pharmacy unavailable.",
        404
      );
    }

    const notice = privacyNotice();
    const pilot = false;
    const live = liveEnabled(pharmacyId);

    const availableServices = Array.isArray(
      pharmacy.data.services
    )
      ? pharmacy.data.services.filter(
          (service: string) =>
            SERVICES.includes(service)
        )
      : [];

    const pharmacyBookingEnabled =
      settings.data?.booking_enabled === true;

    const pharmacyEmailVerified =
      settings.data?.email_verified === true;

    const bookingAvailable = Boolean(
      live &&
      notice &&
      pharmacyBookingEnabled &&
      pharmacyEmailVerified &&
      availableServices.length > 0
    );

    // ========================================
    // LOAD AVAILABLE APPOINTMENT SLOTS
    // ========================================

    const requestedDate =
      request.nextUrl.searchParams.get("date");

    if (requestedDate !== null) {

      if (!validDate(requestedDate)) {
        throw new BookingError(
          "Invalid appointment date."
        );
      }

      if (!bookingAvailable) {
        throw new BookingError(
          "Online bookings are unavailable.",
          503
        );
      }

      const slots = await supabase.rpc(
        "pa_available_slots",
        {
          p_pharmacy_id: pharmacyId,
          p_date: requestedDate,
        }
      );

      if (slots.error) {
        console.error(
          "Appointment slot lookup failed:",
          slots.error.code
        );

        throw new BookingError(
          "Unable to load available appointments.",
          503
        );
      }

      return reply({
        success: true,
        pharmacy_id: pharmacyId,
        date: requestedDate,
        slot_minutes: 30,
        available_slots: (slots.data || []).map(
          (row: { slot_time: string }) =>
            row.slot_time
        ),
      });
    }

    // ========================================
    // SAFE SERVER-SIDE BOOKING DIAGNOSTICS
    // ========================================

    console.info("[BOOKING CONFIG]", {
      pharmacy_id: pharmacyId,
      pilot_enabled: pilot,
      live_enabled: live,
      privacy_notice_ready: Boolean(notice),
      pharmacy_booking_enabled: pharmacyBookingEnabled,
      pharmacy_email_verified: pharmacyEmailVerified,
      available_services: availableServices.length,
      booking_available: bookingAvailable,
    });

    return reply({
      success: true,

      pharmacy: {
        ...pharmacy.data,
        services: availableServices,
      },

      medical_schemes: schemes.data || [],

      privacy_notice_url: notice,

      booking_enabled: bookingAvailable,

      pilot,
      live,
    });
  } catch (error) {
    return handleError(error);
  }
}

// ============================================
// POST: CREATE OR TRACK APPOINTMENT
// ============================================

export async function POST(request: NextRequest) {
  try {
    const raw = await request.text();

    if (raw.length > 16000) {
      throw new BookingError(
        "Request is too large.",
        413
      );
    }

    let parsed: unknown;

    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new BookingError("Invalid request.");
    }

    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed)
    ) {
      throw new BookingError("Invalid request.");
    }

    const body = parsed as Record<string, unknown>;

    const action = field(body, "action", 30);
    const pharmacyId = field(body, "pharmacy_id", 100);
    const token = field(body, "tracking_token", 64);

    if (!pharmacyId) {
      throw new BookingError("Select a pharmacy.");
    }

    const hash = tokenHash(token);
    const supabase = database();

    // ========================================
    // SECURE BOOKING STATUS LOOKUP
    // ========================================

    if (action === "status") {
      const { data, error } = await supabase
        .from("pa_bookings")
        .select(
          "id,status,requested_at,decline_reason,suggested_appointment_at"
        )
        .eq("pharmacy_id", pharmacyId)
        .eq("tracking_token_hash", hash)
        .maybeSingle();

      if (error) {
        throw new BookingError(
          "Unable to check appointment status.",
          503
        );
      }

      if (!data) {
        throw new BookingError(
          "Booking not found. Check your private code.",
          404
        );
      }

      return reply({
        success: true,
        booking: data,
      });
    }

    if (action !== "create") {
      throw new BookingError("Invalid booking action.");
    }

    // ========================================
    // BOOKING ACTIVATION CONTROL
    // ========================================

    if (
      !liveEnabled(pharmacyId) ||
      !privacyNotice()
    ) {
      throw new BookingError(
        "Online bookings are not yet available.",
        503
      );
    }

    // ========================================
    // PREVENT DUPLICATE BOOKINGS
    // ========================================

    const existing = await supabase
      .from("pa_bookings")
      .select("id,status,requested_at")
      .eq("pharmacy_id", pharmacyId)
      .eq("tracking_token_hash", hash)
      .maybeSingle();

    if (existing.error) {
      throw new BookingError(
        "Unable to verify the booking request.",
        503
      );
    }

    if (existing.data) {
      return reply({
        success: true,
        booking: existing.data,
      });
    }

    // ========================================
    // PATIENT REGISTRATION
    // ========================================

    const firstName = field(body, "first_name", 100);
    const surname = field(body, "surname", 100);

    const documentType =
      field(body, "document_type", 30);

    const documentNumber =
      field(body, "document_number", 50)
        .toUpperCase();

    const passportCountry =
      field(body, "passport_country", 100);

    const dob = field(body, "date_of_birth", 10);
    const gender = field(body, "gender", 30).toLowerCase();
    if (gender && !["male", "female", "other", "prefer_not_to_say"].includes(gender)) {
      throw new BookingError("Select a valid gender option.");
    }
    const mobile = field(body, "mobile_number", 30);
    const email = field(body, "email", 254);

    if (!firstName || !surname) {
      throw new BookingError(
        "First name and surname are required."
      );
    }

    if (!validDate(dob) || dob > todaySA()) {
      throw new BookingError(
        "Enter a valid date of birth."
      );
    }

    if (
      !["sa_id", "passport", "no_identity"]
        .includes(documentType)
    ) {
      throw new BookingError(
        "Select an identification type."
      );
    }

    if (
      documentType === "sa_id" &&
      !validSAID(documentNumber, dob)
    ) {
      throw new BookingError(
        "Invalid SA ID number or date of birth."
      );
    }

    if (
      documentType === "passport" &&
      (!documentNumber || !passportCountry)
    ) {
      throw new BookingError(
        "Enter the passport number and country of issue."
      );
    }

    if (
      documentType === "no_identity" &&
      documentNumber
    ) {
      throw new BookingError(
        "Remove the document number when no identity is available."
      );
    }

    if (
      email &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
      throw new BookingError(
        "Enter a valid email address."
      );
    }

    if (
      mobile &&
      !/^[+0-9 ()-]{7,30}$/.test(mobile)
    ) {
      throw new BookingError(
        "Enter a valid mobile number."
      );
    }

    // ========================================
    // FUNDING DETAILS
    // ========================================

    const funding = field(body, "funding_type", 30);

    const scheme =
      field(body, "medical_scheme_code", 30);

    const member =
      field(body, "medical_aid_number", 100);

    const dependent =
      field(body, "dependent_code", 20);

    const folder =
      field(body, "doh_folder_number", 100);

    if (
      !["doh", "medical_aid"].includes(funding)
    ) {
      throw new BookingError(
        "Select the patient funding type."
      );
    }

    if (
      funding === "medical_aid" &&
      (!scheme || !member)
    ) {
      throw new BookingError(
        "Select the medical scheme and enter the membership number."
      );
    }

    // ========================================
    // MULTIPLE HEALTHCARE SERVICES
    // ========================================

    if (
      !Array.isArray(body.services) ||
      body.services.length < 1 ||
      body.services.length > 4 ||
      !body.services.every(
        (value) =>
          typeof value === "string" &&
          SERVICES.includes(value)
      )
    ) {
      throw new BookingError(
        "Select at least one valid healthcare service."
      );
    }

    const services = [
      ...new Set(body.services as string[]),
    ];

    // ========================================
    // SERVER-SIDE PHARMACY VERIFICATION
    // ========================================

    const [currentPharmacy, currentSettings] =
      await Promise.all([
        supabase
          .from("pa_pharmacies")
          .select("id,services")
          .eq("id", pharmacyId)
          .eq("active", true)
          .eq("services_verified", true)
          .maybeSingle(),

        supabase
          .from("pa_booking_settings")
          .select("booking_enabled,email_verified")
          .eq("pharmacy_id", pharmacyId)
          .maybeSingle(),
      ]);

    if (
      currentPharmacy.error ||
      currentSettings.error
    ) {
      throw new BookingError(
        "Unable to verify pharmacy availability.",
        503
      );
    }

    if (
      !currentPharmacy.data ||
      !currentSettings.data?.booking_enabled ||
      !currentSettings.data?.email_verified
    ) {
      throw new BookingError(
        "Online bookings are not yet available at this pharmacy.",
        503
      );
    }

    // ========================================
    // VERIFY PHARMACY SERVICES
    // ========================================

    const offeredServices: string[] =
      Array.isArray(currentPharmacy.data.services)
        ? currentPharmacy.data.services.filter(
            (service: string) =>
              SERVICES.includes(service)
          )
        : [];

    if (
      !services.every(
        (service) =>
          offeredServices.includes(service)
      )
    ) {
      throw new BookingError(
        "One or more selected services are unavailable at this pharmacy."
      );
    }

    // ========================================
    // APPOINTMENT DATE AND TIME
    // AFRICA/JOHANNESBURG UTC+02:00
    // ========================================

    const date =
      field(body, "appointment_date", 10);

    const time =
      field(body, "appointment_time", 5);

    if (
      !validDate(date) ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
    ) {
      throw new BookingError(
        "Select a valid appointment date and time."
      );
    }

    const appointment = new Date(
      `${date}T${time}:00+02:00`
    );

    if (
      !Number.isFinite(appointment.getTime()) ||
      appointment.getTime() <= Date.now()
    ) {
      throw new BookingError(
        "Select a future appointment time."
      );
    }

    // ========================================
    // PRIVACY ACKNOWLEDGEMENT
    // ========================================

    if (body.privacy_acknowledged !== true) {
      throw new BookingError(
        "Please acknowledge the patient privacy notice."
      );
    }

    // ========================================
    // SAVE PENDING APPOINTMENT
    // ========================================

    // Existing database triggers are expected
    // to validate availability and queue email.

    const { data, error } = await supabase
      .from("pa_bookings")
      .insert({
        pharmacy_id: pharmacyId,

        first_name: firstName,
        surname,

        document_type: documentType,

        document_number:
          documentType === "no_identity"
            ? null
            : documentNumber,

        passport_country:
          documentType === "passport"
            ? passportCountry
            : "",

        date_of_birth: dob,
        gender: gender || null,

        mobile_number: mobile || null,

        email: email || null,

        funding_type: funding,

        doh_folder_number:
          funding === "doh"
            ? folder || null
            : null,

        medical_scheme_code:
          funding === "medical_aid"
            ? scheme
            : null,

        medical_aid_number:
          funding === "medical_aid"
            ? member
            : null,

        dependent_code:
          funding === "medical_aid"
            ? dependent || null
            : null,

        services,

        requested_at:
          appointment.toISOString(),

        status: "pending",

        tracking_token_hash: hash,

        privacy_notice_version: "1.0",

        privacy_acknowledged_at:
          new Date().toISOString(),
      })
      .select("id,status,requested_at")
      .single();

    // ========================================
    // HANDLE DATABASE ERRORS
    // ========================================

    if (error) {
      if (error.code === "23505") {
        const retry = await supabase
          .from("pa_bookings")
          .select("id,status,requested_at")
          .eq("pharmacy_id", pharmacyId)
          .eq("tracking_token_hash", hash)
          .maybeSingle();

        if (retry.data && !retry.error) {
          return reply({
            success: true,
            booking: retry.data,
          });
        }
      }

      console.error(
        "Booking insert failed:",
        error.code
      );

      throw new BookingError(
        "Unable to save the appointment. Check the pharmacy availability and registration details.",
        400
      );
    }

    // ========================================
    // SUCCESSFUL BOOKING REQUEST
    // ========================================

    return reply(
      {
        success: true,

        booking: data,

        message:
          "Appointment request saved. Awaiting pharmacy acceptance.",
      },
      201
    );
  } catch (error) {
    return handleError(error);
  }
}

