"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

const reasons: Record<string, string> = {
  overbooked: "Pharmacy is overbooked",
  nurse_unavailable: "Nurse not available",
  next_week: "Reschedule to the following week",
  pharmacist_unavailable: "Pharmacist not available",
  service_unavailable: "Healthcare service unavailable",
};

const serviceNames: Record<string, string> = {
  family_planning: "Family planning",
  immunisations: "Immunisations",
  hiv_prep_pep: "HIV prevention (PrEP / PEP)",
  hpv_screening: "HPV screening",
};

const mailStatus: Record<string, string> = {
  queued: "Patient notification queued.",
  processing: "Patient notification being processed.",
  sent: "Patient email accepted by the email provider.",
  failed: "Patient notification failed. Contact support.",
  not_queued: "Patient notification not yet queued.",
  unknown: "Email status temporarily unavailable.",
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

  details_error: boolean;

  patient_notification: {
    status: string;
    sent_at: string | null;
  } | null;
};

// ============================================
// FORMAT APPOINTMENT DATE AND TIME
// ============================================

function format(value: string) {
  const date = new Date(value);

  if (!Number.isFinite(date.getTime())) {
    return "Not available";
  }

  return date.toLocaleString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    dateStyle: "full",
    timeStyle: "short",
  });
}

// ============================================
// PASSWORDLESS API REQUEST
// ============================================

async function requestRsvp(
  payload: object
): Promise<Booking> {
  const response = await fetch("/api/rsvp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    cache: "no-store",
  });

  const body = await response.json();

  if (!response.ok || !body.booking) {
    throw new Error(
      body.error || "Unable to process appointment."
    );
  }

  return body.booking;
}

// ============================================
// RSVP PAGE
// ============================================

export default function RsvpPage() {
  const [token, setToken] = useState("");

  const initialLink = useRef<{
    token: string;
    decision: string | null;
  } | null>(null);

  const [booking, setBooking] =
    useState<Booking | null>(null);

  const [decision, setDecision] =
    useState<"accept" | "decline" | "">("");

  const [reason, setReason] = useState("");

  const [date, setDate] = useState("");

  const [time, setTime] = useState("");

  const [busy, setBusy] = useState(true);

  const [error, setError] = useState("");

  // ==========================================
  // LOAD APPOINTMENT AUTOMATICALLY
  // ==========================================

  useEffect(() => {
    const params = new URLSearchParams(
      window.location.hash.slice(1)
    );

    if (!initialLink.current) {
      initialLink.current = {
        token: params.get("token") || "",
        decision: params.get("decision"),
      };
    }

    const {
      token: value,
      decision: chosen,
    } = initialLink.current;

    setToken(value);

    if (value) {
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname +
          window.location.search
      );
    }

    if (
      chosen === "accept" ||
      chosen === "decline"
    ) {
      setDecision(chosen);
    }

    let active = true;

    if (!value) {
      setError(
        "Please open your latest appointment email link."
      );

      setBusy(false);

      return;
    }

    requestRsvp({
      action: "view",
      token: value,
    })
      .then((data) => {
        if (active) {
          setBooking(data);
        }
      })
      .catch((e) => {
        if (active) {
          setError(
            e instanceof Error
              ? e.message
              : "Unable to load appointment."
          );
        }
      })
      .finally(() => {
        if (active) {
          setBusy(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  // ==========================================
  // REFRESH PATIENT NOTIFICATION STATUS
  // ==========================================

  const bookingStatus = booking?.status;

  const notification =
    booking?.patient_notification?.status;

  useEffect(() => {
    if (
      !token ||
      !["accepted", "declined"].includes(
        bookingStatus || ""
      ) ||
      ![
        "queued",
        "processing",
        "not_queued",
        "unknown",
      ].includes(notification || "")
    ) {
      return;
    }

    let active = true;

    let timer: ReturnType<typeof setTimeout>;

    let count = 0;

    const refreshStatus = async () => {
      count++;

      try {
        const data = await requestRsvp({
          action: "view",
          token,
        });

        if (!active) return;

        setBooking(data);

        if (
          ["sent", "failed"].includes(
            data.patient_notification?.status ||
              ""
          )
        ) {
          return;
        }
      } catch {
        // Manual refresh remains available.
      }

      if (active && count < 12) {
        timer = setTimeout(
          refreshStatus,
          10000
        );
      }
    };

    timer = setTimeout(refreshStatus, 10000);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [token, bookingStatus, notification]);

  // ==========================================
  // SUBMIT APPOINTMENT RESPONSE
  // ==========================================

  async function submit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (
      busy ||
      !decision ||
      !booking?.patient_details ||
      booking.status !== "pending"
    ) {
      return;
    }

    if (decision === "decline" && !reason) {
      setError(
        "Please select a reason for declining."
      );
      return;
    }

    if (
      decision === "decline" &&
      Boolean(date) !== Boolean(time)
    ) {
      setError(
        "Please select both an alternative date and time."
      );
      return;
    }

    setBusy(true);
    setError("");

    try {
      const result = await requestRsvp({
        token,

        action: decision,

        reason:
          decision === "decline"
            ? reason
            : null,

        date:
          decision === "decline"
            ? date
            : null,

        time:
          decision === "decline"
            ? time
            : null,
      });

      setBooking(result);
      setDecision("");
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Unable to save response."
      );
    } finally {
      setBusy(false);
    }
  }

  // ==========================================
  // MANUAL REFRESH
  // ==========================================

  async function refresh() {
    if (!token || busy) return;

    setError("");
    setBusy(true);

    try {
      const result = await requestRsvp({
        action: "view",
        token,
      });

      setBooking(result);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Unable to refresh appointment."
      );
    } finally {
      setBusy(false);
    }
  }

  // ==========================================
  // PAGE LAYOUT
  // ==========================================

  return (
    <main className="rsvp-page">

      <div className="rsvp-brand">
        <h1>PharmacyAppointments</h1>

        <p>
          Community Pharmacy · South Africa
        </p>
      </div>

      <section className="rsvp-panel">

        <h2>Appointment Request</h2>

        {busy && !booking && (
          <p className="center">
            Loading appointment...
          </p>
        )}

        {booking && (
          <>

            <div className="pharmacy-summary">

              <h3>{booking.pharmacy_name}</h3>

              <p className="appointment-label">
                Requested appointment
              </p>

              <p className="appointment-date">
                {format(booking.requested_at)}
                {" (SAST)"}
              </p>

              <span
                className={
                  "status " + booking.status
                }
              >
                {booking.status.toUpperCase()}
              </span>

            </div>

            {booking.status === "pending" ? (
              <>

                {/* PATIENT INFORMATION */}

                <div className="details">

                  <h3>
                    Patient appointment information
                  </h3>

                  {booking.patient_details ? (
                    <dl>

                      <dt>Patient gender</dt>

                      <dd>
                        {booking.patient_details.gender}
                      </dd>

                      <dt>Patient age</dt>

                      <dd>
                        {booking.patient_details.age ===
                        null
                          ? "Not recorded"
                          : `${booking.patient_details.age} years`}
                      </dd>

                      <dt>Healthcare service</dt>

                      <dd>
                        {booking.patient_details.services
                          .length
                          ? booking.patient_details.services
                              .map(
                                (service) =>
                                  serviceNames[service] ||
                                  service.replace(
                                    /_/g,
                                    " "
                                  )
                              )
                              .join(", ")
                          : "Not recorded"}
                      </dd>

                    </dl>
                  ) : (
                    <>

                      <p>
                        Patient information could
                        not be loaded.
                      </p>

                      <button
                        type="button"
                        className="full secondary"
                        disabled={busy}
                        onClick={refresh}
                      >
                        Reload patient details
                      </button>

                    </>
                  )}

                </div>

                {/* ACCEPT OR DECLINE */}

                <form onSubmit={submit}>

                  <h3>Pharmacy response</h3>

                  <p className="muted">
                    Review the appointment details
                    and select your response.
                  </p>

                  <div className="choices">

                    <button
                      type="button"
                      className={
                        decision === "accept"
                          ? "accept selected"
                          : "accept"
                      }
                      aria-pressed={
                        decision === "accept"
                      }
                      disabled={
                        busy ||
                        !booking.patient_details
                      }
                      onClick={() =>
                        setDecision("accept")
                      }
                    >
                      ✓ Accept
                    </button>

                    <button
                      type="button"
                      className={
                        decision === "decline"
                          ? "decline selected"
                          : "decline"
                      }
                      aria-pressed={
                        decision === "decline"
                      }
                      disabled={
                        busy ||
                        !booking.patient_details
                      }
                      onClick={() =>
                        setDecision("decline")
                      }
                    >
                      ✕ Decline
                    </button>

                  </div>

                  {/* DECLINE REASONS */}

                  {decision === "decline" && (
                    <div className="decline-section">

                      <label>
                        Reason for declining *

                        <select
                          required
                          value={reason}
                          onChange={(e) =>
                            setReason(
                              e.target.value
                            )
                          }
                        >
                          <option value="">
                            Select decline reason
                          </option>

                          {Object.entries(
                            reasons
                          ).map(([key, label]) => (
                            <option
                              key={key}
                              value={key}
                            >
                              {label}
                            </option>
                          ))}
                        </select>

                      </label>

                      <label>
                        Alternative date (optional)

                        <input
                          type="date"
                          value={date}
                          onChange={(e) => {
                            setDate(
                              e.target.value
                            );

                            if (!e.target.value) {
                              setTime("");
                            }
                          }}
                        />
                      </label>

                      {date && (
                        <label>
                          Alternative time (SAST)

                          <input
                            type="time"
                            step={1800}
                            required
                            value={time}
                            onChange={(e) =>
                              setTime(
                                e.target.value
                              )
                            }
                          />
                        </label>
                      )}

                      <small>
                        The alternative is a
                        suggestion. The patient
                        must request the new
                        appointment separately.
                      </small>

                    </div>
                  )}

                  {/* CONFIRM RESPONSE */}

                  <button
                    type="submit"
                    className={
                      decision === "decline"
                        ? "full confirm declined-button"
                        : "full confirm"
                    }
                    disabled={
                      busy ||
                      !booking.patient_details ||
                      !decision ||
                      (
                        decision === "decline" &&
                        (
                          !reason ||
                          (!!date && !time)
                        )
                      )
                    }
                  >
                    {busy
                      ? "Saving response..."
                      : decision === "accept"
                      ? "Confirm acceptance"
                      : decision === "decline"
                      ? "Confirm decline"
                      : "Confirm response"}
                  </button>

                </form>

              </>
            ) : ["accepted", "declined"].includes(
              booking.status
            ) ? (
              <>

                {/* RESPONSE CONFIRMATION */}

                <div
                  className={
                    booking.status === "accepted"
                      ? "success"
                      : "declined-message"
                  }
                >

                  <h3>
                    {booking.status === "accepted"
                      ? "Appointment accepted"
                      : "Appointment declined"}
                  </h3>

                  <p>
                    Your response has been saved
                    successfully.
                  </p>

                </div>

                {booking.decline_reason && (
                  <div className="details">

                    <strong>
                      Reason for declining
                    </strong>

                    <p>
                      {reasons[
                        booking.decline_reason
                      ] || "Contact pharmacy"}
                    </p>

                  </div>
                )}

                {booking.suggested_appointment_at && (
                  <div className="details">

                    <strong>
                      Suggested alternative
                    </strong>

                    <p>
                      {format(
                        booking.suggested_appointment_at
                      )}
                    </p>

                  </div>
                )}

                {/* PATIENT EMAIL STATUS */}

                {booking.patient_notification && (
                  <div className="details">

                    <h3>Patient notification</h3>

                    <p role="status">
                      {mailStatus[
                        booking.patient_notification
                          .status
                      ] || "Status unavailable"}
                    </p>

                    {booking.patient_notification
                      .sent_at && (
                      <small>
                        Sent:{" "}
                        {format(
                          booking.patient_notification
                            .sent_at
                        )}
                      </small>
                    )}

                    <button
                      type="button"
                      className="full secondary"
                      disabled={busy}
                      onClick={refresh}
                    >
                      Refresh notification status
                    </button>

                  </div>
                )}

              </>
            ) : (
              <div className="details">
                This appointment is no longer
                awaiting a response.
              </div>
            )}

          </>
        )}

        {/* ERROR MESSAGE */}

        {error && (
          <div
            className="error"
            role="alert"
          >
            {error}
          </div>
        )}

        {!booking && token && !busy && (
          <button
            type="button"
            className="full secondary"
            onClick={refresh}
          >
            Retry loading appointment
          </button>
        )}

        <div className="confidential">

          Confidential: This private appointment
          link is intended for the receiving
          pharmacy only. Do not forward it.

          If you reload this page, reopen the
          original appointment email link.

        </div>

      </section>

      {/* PAGE STYLING */}

      <style jsx>{`

        .rsvp-page {
          position: relative;
          width: 100%;
          max-width: 680px;
          margin: 24px auto;
          padding: 16px;
          box-sizing: border-box;
          font-family: Arial, sans-serif;
          color: #203b39;
        }

        .rsvp-brand {
          position: static !important;
          inset: auto !important;
          width: auto;
          height: auto;
          background: #14675e;
          color: white;
          border-radius: 14px;
          padding: 24px;
          margin-bottom: 18px;
        }

        .rsvp-brand h1 {
          color: white;
          margin: 0;
          font-size: 27px;
          line-height: 1.3;
          overflow-wrap: anywhere;
        }

        .rsvp-brand p {
          color: #e5f5f2;
          margin: 8px 0 0;
          font-size: 14px;
          line-height: 1.5;
        }

        .rsvp-panel {
          position: static !important;
          background: white;
          border-radius: 14px;
          border: 1px solid #d9e6e3;
          padding: 24px;
        }

        h2 {
          margin: 0 0 20px;
          text-align: center;
          font-size: 23px;
          color: #203b39;
        }

        h3 {
          margin: 0 0 14px;
          font-size: 18px;
        }

        .center {
          text-align: center;
        }

        .pharmacy-summary {
          text-align: center;
          padding: 18px;
          background: #f6faf9;
          border-radius: 10px;
        }

        .pharmacy-summary h3 {
          color: #14675e;
          font-size: 22px;
          margin-bottom: 12px;
        }

        .appointment-label {
          color: #536b68;
          font-size: 13px;
          margin-bottom: 6px;
        }

        .appointment-date {
          font-weight: bold;
          margin: 0 0 16px;
          line-height: 1.6;
        }

        .status {
          display: inline-block;
          padding: 8px 16px;
          border-radius: 6px;
          font-size: 12px;
          font-weight: bold;
        }

        .pending {
          background: #fff3cd;
          color: #854d0e;
        }

        .accepted {
          background: #dcfce7;
          color: #166534;
        }

        .declined {
          background: #fee2e2;
          color: #991b1b;
        }

        .details {
          background: #edf6f3;
          padding: 20px;
          margin: 20px 0;
          border-radius: 10px;
          overflow-wrap: anywhere;
        }

        .details h3 {
          margin-bottom: 16px;
          color: #14675e;
        }

        dl {
          display: grid;
          grid-template-columns:
            minmax(95px, 1fr)
            minmax(0, 1.4fr);
          gap: 14px;
          margin: 0;
        }

        dt {
          font-weight: 600;
          color: #536b68;
          font-size: 14px;
        }

        dd {
          margin: 0;
          font-weight: 600;
          font-size: 15px;
        }

        .choices {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 12px;
          margin-bottom: 18px;
        }

        button {
          padding: 15px;
          border: 1px solid #14675e;
          border-radius: 8px;
          background: white;
          color: #14675e;
          font: inherit;
          font-weight: 600;
          cursor: pointer;
        }

        button:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .accept {
          border-color: #15803d;
          color: #15803d;
        }

        .accept.selected {
          background: #15803d;
          color: white;
        }

        .decline {
          border-color: #b91c1c;
          color: #b91c1c;
        }

        .decline.selected {
          background: #b91c1c;
          color: white;
        }

        .confirm {
          background: #14675e;
          color: white;
          border-color: #14675e;
        }

        .declined-button {
          background: #b91c1c;
          border-color: #b91c1c;
        }

        .full {
          width: 100%;
          margin-top: 16px;
        }

        .secondary {
          background: #ffffff;
          color: #14675e;
        }

        .muted {
          color: #536b68;
          font-size: 14px;
          line-height: 1.6;
        }

        .decline-section {
          padding: 16px;
          background: #fff8f6;
          border: 1px solid #f2dbd7;
          border-radius: 8px;
        }

        label {
          display: block;
          font-weight: 600;
          margin-bottom: 16px;
        }

        input,
        select {
          display: block;
          width: 100%;
          margin-top: 8px;
          padding: 12px;
          box-sizing: border-box;
          border: 1px solid #bfd3cf;
          border-radius: 8px;
          background: white;
          color: #203b39;
          font: inherit;
        }

        small {
          display: block;
          color: #536b68;
          line-height: 1.6;
          font-size: 12px;
        }

        .success {
          background: #dcfce7;
          color: #166534;
          padding: 20px;
          border-radius: 10px;
          margin-top: 20px;
        }

        .declined-message {
          background: #fee2e2;
          color: #991b1b;
          padding: 20px;
          border-radius: 10px;
          margin-top: 20px;
        }

        .error {
          background: #fee2e2;
          color: #991b1b;
          padding: 14px;
          border-radius: 8px;
          margin-top: 20px;
        }

        .confidential {
          border-top: 1px solid #d9e6e3;
          padding-top: 18px;
          margin-top: 25px;
          font-size: 12px;
          line-height: 1.6;
          color: #536b68;
        }

        @media (max-width: 480px) {
          .rsvp-page {
            padding: 10px;
            margin: 12px auto;
          }

          .rsvp-panel {
            padding: 16px;
          }

          .rsvp-brand {
            padding: 18px;
          }

          .rsvp-brand h1 {
            font-size: 22px;
          }

          .details {
            padding: 16px;
          }
        }

      `}</style>

    </main>
  );
}
