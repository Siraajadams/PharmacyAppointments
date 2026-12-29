"use client";

import { useEffect, useState, type FormEvent } from "react";
import { createClient } from "@supabase/supabase-js";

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
  patient_details: {
    gender: string;
    age: number | null;
    services: string[];
  } | null;
  details_locked: boolean;
  details_error: boolean;
  patient_notification: {
    status: string;
    sent_at: string | null;
  } | null;
};

const format = (value: string) =>
  new Date(value).toLocaleString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    dateStyle: "full",
    timeStyle: "short"
  });

async function requestRsvp(
  payload: object,
  jwt = ""
): Promise<Booking> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json"
  };

  if (jwt) {
    headers.Authorization = "Bearer " + jwt;
  }

  const response = await fetch("/api/rsvp", {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    cache: "no-store"
  });

  const body = await response.json();

  if (!response.ok) {
    throw new Error(body.error || "Unable to process appointment.");
  }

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
  const [jwt, setJwt] = useState("");
  const [booking, setBooking] = useState<Booking | null>(null);

  const [decision, setDecision] =
    useState<"accept" | "decline" | "">("");

  const [reason, setReason] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(
      window.location.hash.slice(1)
    );

    const value = params.get("token") || "";
    const chosen = params.get("decision");

    setToken(value);

    if (chosen === "accept" || chosen === "decline") {
      setDecision(chosen);
    }

    let active = true;

    if (!value) {
      setError("Open the original appointment email link.");
      setBusy(false);
      return;
    }

    requestRsvp({
      action: "view",
      token: value
    })
      .then(data => {
        if (active) setBooking(data);
      })
      .catch(e => {
        if (active) {
          setError(
            e instanceof Error ? e.message : "Unable to load."
          );
        }
      })
      .finally(() => {
        if (active) setBusy(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // Automatically refresh the email delivery status.
  // This does not create or resend any email.

  const bookingStatus = booking?.status;
  const notification = booking?.patient_notification?.status;

  useEffect(() => {
    if (
      !token ||
      !["accepted", "declined"].includes(bookingStatus || "") ||
      !["queued", "processing", "not_queued", "unknown"]
        .includes(notification || "")
    ) return;

    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let count = 0;

    const refresh = async () => {
      count++;

      try {
        const data = await requestRsvp({
          action: "view",
          token
        }, jwt);

        if (!active) return;

        setBooking(data);

        if (
          ["sent", "failed"].includes(
            data.patient_notification?.status || ""
          )
        ) return;

      } catch {
        // Manual refresh remains available.
      }

      if (active && count < 12) {
        timer = setTimeout(refresh, 10000);
      }
    };

    timer = setTimeout(refresh, 10000);

    return () => {
      active = false;
      clearTimeout(timer);
    };

  }, [token, jwt, bookingStatus, notification]);

  // Authorise access to patient demographics.

  async function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (busy) return;

    setBusy(true);
    setError("");

    try {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;

      const key =
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

      if (!url || !key) {
        throw new Error(
          "Pharmacy sign-in configuration unavailable."
        );
      }

      const client = createClient(url, key, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false
        }
      });

      const { data, error: authError } =
        await client.auth.signInWithPassword({
          email: email.trim(),
          password
        });

      if (authError || !data.session) {
        throw new Error(
          "Unable to sign in. Check your pharmacy account."
        );
      }

      const accessToken = data.session.access_token;

      const result = await requestRsvp({
        action: "view",
        token
      }, accessToken);

      if (result.details_locked) {
        throw new Error(
          "Use the confirmed account matching the pharmacy booking email."
        );
      }

      setJwt(accessToken);
      setBooking(result);

    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Unable to sign in."
      );
    } finally {
      setPassword("");
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (busy || !decision) return;

    setBusy(true);
    setError("");

    try {
      setBooking(await requestRsvp({
        token,
        action: decision,
        reason,
        date,
        time
      }, jwt));

      setDecision("");

    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Unable to save response."
      );
    } finally {
      setBusy(false);
    }
  }

  async function refresh() {
    setError("");
    setBusy(true);

    try {
      setBooking(await requestRsvp({
        action: "view",
        token
      }, jwt));
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Unable to refresh."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="rsvp">

      <header className="brand">
        <h1>PharmacyAppointments</h1>
        <p>Community Pharmacy · South Africa</p>
      </header>

      <section className="panel">

        <h2>RSVP Appointment Request</h2>

        {busy && !booking && (
          <p>Loading appointment...</p>
        )}

        {booking && <>
          <h3>{booking.pharmacy_name}</h3>

          <p className="center">
            {format(booking.requested_at)}
          </p>

          <p className="status">
            Status: {booking.status.toUpperCase()}
          </p>

          {booking.status === "pending" ? <>

            <div className="details">

              <h3>Patient appointment information</h3>

              {booking.patient_details ? (
                <dl>
                  <dt>Gender</dt>
                  <dd>{booking.patient_details.gender}</dd>

                  <dt>Age</dt>
                  <dd>
                    {booking.patient_details.age === null
                      ? "Not recorded"
                      : booking.patient_details.age + " years"}
                  </dd>

                  <dt>Reason for appointment</dt>
                  <dd>
                    {booking.patient_details.services.length
                      ? booking.patient_details.services.map(
                          s => serviceNames[s] || s.replace(/_/g, " ")
                        ).join(", ")
                      : "Not recorded"}
                  </dd>
                </dl>
              ) : booking.details_locked ? <>

                <p>
                  Sign in using the verified pharmacy booking
                  email to view patient information.
                </p>

                <form onSubmit={unlock}>
                  <label>
                    Pharmacy email
                    <input
                      type="email"
                      autoComplete="username"
                      required
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                    />
                  </label>

                  <label>
                    Password
                    <input
                      type="password"
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                    />
                  </label>

                  <button
                    className="primary full"
                    type="submit"
                    disabled={busy}
                  >
                    View patient details
                  </button>
                </form>

              </> : (
                <p>
                  {booking.details_error
                    ? "Patient details unavailable. Refresh or contact support."
                    : "Patient details unavailable."}
                </p>
              )}

            </div>

            <form onSubmit={submit}>

              <p>Select your response to the appointment request.</p>

              <div className="choices">

                <button
                  type="button"
                  className="accept"
                  aria-pressed={decision === "accept"}
                  disabled={busy}
                  onClick={() => setDecision("accept")}
                >
                  ✓ Accept
                </button>

                <button
                  type="button"
                  className="decline"
                  aria-pressed={decision === "decline"}
                  disabled={busy}
                  onClick={() => setDecision("decline")}
                >
                  ✕ Decline
                </button>

              </div>

              {decision === "decline" && <>

                <label>
                  Reason for declining *

                  <select
                    required
                    value={reason}
                    onChange={e => setReason(e.target.value)}
                  >
                    <option value="">
                      Select decline reason
                    </option>

                    {Object.entries(reasons).map(([k, v]) => (
                      <option key={k} value={k}>{v}</option>
                    ))}
                  </select>
                </label>

                <label>
                  Suggested alternative date (optional)

                  <input
                    type="date"
                    value={date}
                    onChange={e => {
                      setDate(e.target.value);
                      if (!e.target.value) setTime("");
                    }}
                  />
                </label>

                {date && (
                  <label>
                    Suggested time (SAST)

                    <input
                      type="time"
                      step={1800}
                      required
                      value={time}
                      onChange={e => setTime(e.target.value)}
                    />
                  </label>
                )}

                <small>
                  An alternative is a suggestion only.
                  Patient must request it separately.
                </small>

              </>}

              <button
                className="primary full"
                type="submit"
                disabled={
                  busy ||
                  !decision ||
                  (
                    decision === "decline" &&
                    (!reason || (!!date && !time))
                  )
                }
              >
                {busy ? "Saving..." : "Confirm response"}
              </button>

            </form>

          </> : <>

            <p className="success">
              Your appointment response has been recorded.
            </p>

            {booking.decline_reason && (
              <p>
                Reason: {
                  reasons[booking.decline_reason] ||
                  "Contact pharmacy"
                }
              </p>
            )}

            {booking.suggested_appointment_at && (
              <p>
                Suggested alternative: {
                  format(booking.suggested_appointment_at)
                }
              </p>
            )}

            {booking.patient_notification && (
              <div className="details">

                <strong>Patient notification</strong>

                <p role="status">
                  {mailStatus[booking.patient_notification.status] ||
                    "Email status unavailable."}
                </p>

                {booking.patient_notification.status === "sent" &&
                  booking.patient_notification.sent_at && (
                  <small>
                    Sent: {format(booking.patient_notification.sent_at)}.
                    Inbox receipt is not confirmed here.
                  </small>
                )}

                <button
                  type="button"
                  className="full"
                  disabled={busy}
                  onClick={refresh}
                >
                  Refresh email status
                </button>

              </div>
            )}

          </>}

        </>}

        {error && (
          <p className="error" role="alert">{error}</p>
        )}

        <small>
          Confidential: do not forward this private response link.
          Patient details are visible only after authorised sign-in.
        </small>

      </section>

      <style jsx>{`
        .rsvp {
          max-width: 650px;
          margin: 24px auto;
          padding: 16px;
          color: #203b39;
          font-family: Arial, sans-serif;
          box-sizing: border-box;
        }

        .brand {
          background: #14675e;
          color: white;
          border-radius: 14px;
          padding: 24px;
        }

        .brand h1 {
          font-size: 26px;
          margin: 0;
          overflow-wrap: anywhere;
        }

        .brand p {
          color: #e5f5f2;
          margin: 8px 0 0;
        }

        .panel {
          background: white;
          border: 1px solid #d9e6e3;
          border-radius: 14px;
          padding: 24px;
          margin-top: 18px;
        }

        h2, .panel > h3, .center, .status {
          text-align: center;
        }

        .status, .details {
          background: #edf6f3;
          padding: 16px;
          border-radius: 8px;
        }

        .status { font-weight: bold; }

        .details {
          margin: 18px 0;
          overflow-wrap: anywhere;
        }

        .details h3 { margin: 0 0 12px; }

        dl {
          display: grid;
          grid-template-columns: minmax(95px,1fr) minmax(0,2fr);
          gap: 12px;
          margin: 0;
        }

        dt {
          font-weight: 600;
          color: #536b68;
        }

        dd {
          margin: 0;
          font-weight: 600;
        }

        .choices {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 12px;
        }

        button {
          padding: 14px;
          border: 1px solid #14675e;
          border-radius: 9px;
          font: inherit;
          font-weight: 600;
          cursor: pointer;
          color: #14675e;
          background: white;
        }

        .decline {
          color: #a52d2d;
          border-color: #a52d2d;
        }

        .accept[aria-pressed=true], .primary {
          background: #14675e;
          color: white;
        }

        .decline[aria-pressed=true] {
          background: #a52d2d;
          color: white;
        }

        .full {
          width: 100%;
          margin: 14px 0;
        }

        button:disabled {
          opacity: .5;
          cursor: not-allowed;
        }

        label {
          display: block;
          margin-top: 16px;
          font-weight: 600;
        }

        input, select {
          width: 100%;
          box-sizing: border-box;
          padding: 12px;
          margin-top: 8px;
          border: 1px solid #bfd3cf;
          border-radius: 8px;
          background: white;
          color: #203b39;
          font: inherit;
        }

        small {
          display: block;
          margin-top: 12px;
          line-height: 1.5;
          color: #536b68;
        }

        .error {
          background: #fff0ef;
          color: #922c24;
          padding: 12px;
          border-radius: 8px;
        }

        .success {
          background: #e4f4ef;
          color: #14675e;
          padding: 16px;
          border-radius: 8px;
          font-weight: bold;
        }

        @media(max-width:480px) {
          .panel { padding: 16px; }
          .brand { padding: 18px; }
          .brand h1 { font-size: 22px; }
        }

      `}</style>

    </main>
  );
}
