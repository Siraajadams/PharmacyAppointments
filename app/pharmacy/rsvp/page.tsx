
"use client";

import {
  useEffect,
  useState,
  type FormEvent
} from "react";

const reasons: Record<string, string> = {
  overbooked:
    "Pharmacy is overbooked",

  nurse_unavailable:
    "Nurse not available",

  next_week:
    "Please reschedule to the following week",

  pharmacist_unavailable:
    "Pharmacist not available",

  service_unavailable:
    "Healthcare service unavailable"
};

type Booking = {
  pharmacy_name: string;
  status: string;
  requested_at: string;
  decline_reason: string | null;
  suggested_appointment_at: string | null;
};

const format = (value: string) =>
  new Date(value).toLocaleString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    dateStyle: "full",
    timeStyle: "short"
  });

export default function RsvpPage() {

  const [token, setToken] = useState("");

  const [booking, setBooking] =
    useState<Booking | null>(null);

  const [decision, setDecision] =
    useState<"accept" | "decline" | "">("");

  const [reason, setReason] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {

    const value = new URLSearchParams(
      window.location.hash.slice(1)
    ).get("token") || "";

    setToken(value);

    let active = true;

    if (!value) {
      setError("Open the original appointment email link.");
      setBusy(false);
      return;
    }

    fetch("/api/rsvp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        action: "view",
        token: value
      }),
      cache: "no-store"
    })
      .then(async response => {
        const data = await response.json();

        if (!response.ok) {
          throw new Error(
            data.error || "Unable to load appointment."
          );
        }

        if (active) setBooking(data.booking);
      })
      .catch(e => {
        if (active) {
          setError(
            e instanceof Error
              ? e.message
              : "Unable to load appointment."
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

  async function submit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (busy || !decision) return;

    setBusy(true);
    setError("");

    try {
      const response = await fetch("/api/rsvp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          token,
          action: decision,
          reason,
          date,
          time
        }),
        cache: "no-store"
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || "Unable to save response."
        );
      }

      setBooking(data.booking);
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

  return (

    <main className="rsvp">

      <div className="brand">
        <h1>PharmacyAppointments</h1>
        <p>Community Pharmacy · South Africa</p>
      </div>

      <section className="panel">

        <h2>RSVP Appointment Request</h2>

        {busy && !booking && (
          <p>Loading appointment...</p>
        )}

        {booking && (
          <>
            <h3>{booking.pharmacy_name}</h3>

            <p className="date">
              {format(booking.requested_at)}
            </p>

            <p className="status">
              Status: {booking.status.toUpperCase()}
            </p>

            {booking.status === "pending" ? (

              <form onSubmit={submit}>

                <p>
                  Select your response to the
                  appointment request.
                </p>

                <div className="choices">

                  <button
                    type="button"
                    aria-pressed={decision === "accept"}
                    className="accept"
                    disabled={busy}
                    onClick={() => setDecision("accept")}
                  >
                    ✓ Accept
                  </button>

                  <button
                    type="button"
                    aria-pressed={decision === "decline"}
                    className="decline"
                    disabled={busy}
                    onClick={() => setDecision("decline")}
                  >
                    ✕ Decline
                  </button>

                </div>

                {decision === "decline" && (
                  <>
                    <label>
                      Reason for declining *

                      <select
                        value={reason}
                        onChange={e =>
                          setReason(e.target.value)
                        }
                        required
                      >
                        <option value="">
                          Select decline reason
                        </option>

                        {Object.entries(reasons).map(
                          ([key, label]) => (
                            <option
                              key={key}
                              value={key}
                            >
                              {label}
                            </option>
                          )
                        )}

                      </select>
                    </label>

                    <label>
                      Suggested alternative date
                      (optional)

                      <input
                        type="date"
                        value={date}
                        onChange={e => {
                          setDate(e.target.value);

                          if (!e.target.value) {
                            setTime("");
                          }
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
                          onChange={e =>
                            setTime(e.target.value)
                          }
                        />
                      </label>
                    )}

                    <small>
                      An alternative is a suggestion only.
                      The patient must request it separately.
                      Availability will be checked when
                      you confirm.
                    </small>

                  </>
                )}

                <button
                  className="confirm"
                  disabled={
                    busy ||
                    !decision ||
                    (
                      decision === "decline" &&
                      (!reason || (!!date && !time))
                    )
                  }
                  type="submit"
                >
                  {busy
                    ? "Saving..."
                    : "Confirm response"}
                </button>

              </form>

            ) : (

              <>
                <div className="success">
                  Your appointment response
                  has been recorded.
                </div>

                {booking.decline_reason && (
                  <p>
                    Reason:{" "}
                    {reasons[booking.decline_reason]
                      || "Contact pharmacy"}
                  </p>
                )}

                {booking.suggested_appointment_at && (
                  <p>
                    Suggested alternative:{" "}
                    {format(
                      booking.suggested_appointment_at
                    )}
                  </p>
                )}

                <p>
                  Patients can check their private
                  booking status. Email updates
                  are queued when applicable.
                </p>
              </>

            )}

          </>
        )}

        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}

        <small>
          Confidentiality: no patient identity or
          clinical information is shown. Do not
          forward this private response link.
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
          position: static;
        }

        .brand h1 {
          font-size: 26px;
          margin: 0;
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

        h2, h3, .date, .status {
          text-align: center;
        }

        .status {
          background: #edf6f3;
          padding: 12px;
          border-radius: 8px;
          font-weight: bold;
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
        }

        .accept {
          color: #14675e;
          background: white;
        }

        .decline {
          color: #a52d2d;
          border-color: #a52d2d;
          background: white;
        }

        .accept[aria-pressed=true],
        .confirm {
          background: #14675e;
          color: white;
        }

        .decline[aria-pressed=true] {
          background: #a52d2d;
          color: white;
        }

        .confirm {
          width: 100%;
          margin: 18px 0;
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

      `}</style>

    </main>
  );
}
