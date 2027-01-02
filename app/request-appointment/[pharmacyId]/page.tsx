
"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { useParams } from "next/navigation";

const LABELS: Record<string, string> = {
  general: "General pharmacy appointment",
  family_planning: "Family planning & contraception",
  immunisations: "Immunisations",
  hiv_prep_pep: "HIV PrEP & PEP",
  hpv_screening: "HPV screening",
};

type Facility = {
  id: string;
  name: string;
  address: string;
  suburb: string;
  city: string;
  province: string;
  postal_code: string;
  services: string[];
};

export default function CoordinatedAppointmentPage() {
  const params = useParams<{ pharmacyId: string }>();
  const pharmacyId = params.pharmacyId;

  const [pharmacy, setPharmacy] =
    useState<Facility | null>(null);

  const [notice, setNotice] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [service, setService] = useState("general");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reference, setReference] = useState("");

  const requestKey = useRef("");
  const sentBody = useRef("");
  const submitting = useRef(false);

  useEffect(() => {
    const abort = new AbortController();

    setLoading(true);
    setError("");
    setPharmacy(null);
    setReference("");
    setConsent(false);
    setService("general");

    requestKey.current = "";
    sentBody.current = "";

    fetch(
      "/api/coordinated-appointments?pharmacy_id=" +
        encodeURIComponent(pharmacyId),
      {
        cache: "no-store",
        signal: abort.signal,
      }
    )
      .then(async r => {
        const d = await r.json();

        if (!r.ok || !d.success) {
          throw new Error(
            d.error || "Unable to load facility."
          );
        }

        if (!abort.signal.aborted) {
          setPharmacy(d.pharmacy);
          setNotice(d.privacy_notice_url);
        }
      })
      .catch((e: unknown) => {
        if (!abort.signal.aborted) {
          setError(
            e instanceof Error
              ? e.message
              : "Unable to load facility."
          );
        }
      })
      .finally(() => {
        if (!abort.signal.aborted) {
          setLoading(false);
        }
      });

    return () => abort.abort();

  }, [pharmacyId]);

  async function submit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!pharmacy || submitting.current) return;

    setError("");

    if (!consent) {
      setError("Please acknowledge the privacy notice.");
      return;
    }

    const form = {
      pharmacy_id: pharmacy.id,
      patient_name: name,
      contact_phone: phone,
      service,
      date,
      time,
      privacy_acknowledged: consent,
    };

    const body = JSON.stringify(form);

    if (
      !requestKey.current ||
      sentBody.current !== body
    ) {
      requestKey.current = crypto.randomUUID();
      sentBody.current = body;
    }

    submitting.current = true;
    setBusy(true);

    try {
      const response = await fetch(
        "/api/coordinated-appointments",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            ...form,
            request_key: requestKey.current,
          }),
        }
      );

      const d = await response.json();

      if (!response.ok || !d.success) {
        throw new Error(
          d.error || "Unable to submit request."
        );
      }

      setReference(d.reference);
      setName("");
      setPhone("");
      setConsent(false);

    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Unable to submit request. Please retry."
      );

    } finally {
      setBusy(false);
      submitting.current = false;
    }
  }

  const today = new Date(
    Date.now() + 2 * 3600000
  ).toISOString().slice(0, 10);

  return (
    <main className="coord">
      <header className="coord-header">
        <a href="/">
          PharmacyAppointments
        </a>

        <a href="/find-a-pharmacy">
          Find a pharmacy
        </a>
      </header>

      <section className="coord-wrap">
        <h1>Request an appointment</h1>

        {loading && (
          <p>Loading pharmacy details…</p>
        )}

        {error && (
          <p className="coord-error" role="alert">
            {error}
          </p>
        )}

        {pharmacy && (
          <div className="coord-facility">
            <h2>{pharmacy.name}</h2>

            <p>
              {pharmacy.address || "Address to be confirmed"}
            </p>

            <small>
              {[
                pharmacy.suburb,
                pharmacy.city,
                pharmacy.province,
                pharmacy.postal_code,
              ]
                .filter(Boolean)
                .join(", ")}
            </small>
          </div>
        )}

        {reference ? (
          <section
            className="coord-success"
            aria-live="polite"
          >
            <h2>Request received</h2>

            <p>
              Your appointment is not yet confirmed.
              Our coordination team will contact you
              to discuss availability.
            </p>

            <p>
              Request reference:{" "}
              <strong>{reference}</strong>
            </p>

            <a href="/find-a-pharmacy">
              Return to the directory
            </a>
          </section>
        ) : pharmacy && (
          <form
            className="coord-form"
            onSubmit={submit}
          >
            <p className="coord-notice">
              This is an appointment request, not a
              confirmed booking. Your details will be
              stored for the authorised coordination team
              to contact you; no request is automatically
              emailed to the selected pharmacy.
            </p>

            <fieldset disabled={busy}>
              <label>
                Patient name

                <input
                  maxLength={100}
                  minLength={2}
                  required
                  value={name}
                  onChange={e => setName(e.target.value)}
                  autoComplete="name"
                />
              </label>

              <label>
                Contact number

                <input
                  type="tel"
                  maxLength={30}
                  required
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  autoComplete="tel"
                  placeholder="e.g. 082 123 4567"
                />
              </label>

              <label>
                Healthcare service

                <select
                  value={service}
                  onChange={e => setService(e.target.value)}
                >
                  <option value="general">
                    {LABELS.general}
                  </option>

                  {pharmacy.services.map(s => (
                    <option key={s} value={s}>
                      {LABELS[s] || s}
                    </option>
                  ))}
                </select>
              </label>

              <div className="coord-datetime">
                <label>
                  Preferred date

                  <input
                    type="date"
                    required
                    min={today}
                    value={date}
                    onChange={e => setDate(e.target.value)}
                  />
                </label>

                <label>
                  Preferred time (SAST)

                  <input
                    type="time"
                    required
                    value={time}
                    onChange={e => setTime(e.target.value)}
                  />
                </label>
              </div>

              <label className="coord-consent">
                <input
                  type="checkbox"
                  required
                  checked={consent}
                  onChange={e =>
                    setConsent(e.target.checked)
                  }
                />

                <span>
                  I acknowledge the{" "}
                  <a
                    href={notice}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    privacy notice
                  </a>
                  {" "}and agree to be contacted
                  about this appointment request.
                </span>
              </label>

              <button
                type="submit"
                disabled={busy || !consent}
              >
                {busy
                  ? "Submitting…"
                  : "Submit appointment request"}
              </button>
            </fieldset>
          </form>
        )}
      </section>

      <style jsx>{`
        .coord {
          min-height:100vh;
          background:#f4f8f6;
          color:#153a35;
        }

        .coord-header {
          display:flex;
          justify-content:space-between;
          align-items:center;
          gap:14px;
          padding:20px 24px;
          background:#fff;
          border-bottom:1px solid #dbe8e4;
        }

        .coord-header a {
          color:#14675e;
          text-decoration:none;
          font-weight:700;
        }

        .coord-wrap {
          max-width:700px;
          margin:0 auto;
          padding:28px 20px;
        }

        h1 {
          font-size:clamp(27px,5vw,38px);
          margin:0 0 18px;
        }

        h2 {
          font-size:20px;
          margin:0 0 8px;
        }

        p { line-height:1.6; }

        .coord-facility,
        .coord-form,
        .coord-success,
        .coord-error {
          background:#fff;
          border:1px solid #dbe8e4;
          border-radius:14px;
          padding:20px;
          margin-bottom:16px;
        }

        .coord-facility p { margin:0 0 6px; }

        .coord-notice {
          background:#eff6f3;
          padding:12px;
          border-radius:8px;
          font-size:14px;
        }

        .coord-form fieldset {
          border:0;
          padding:0;
          margin:0;
          min-width:0;
        }

        label {
          display:flex;
          flex-direction:column;
          gap:7px;
          font-size:14px;
          font-weight:600;
          margin:14px 0;
        }

        input,
        select {
          width:100%;
          min-width:0;
          box-sizing:border-box;
          padding:12px;
          border:1px solid #b1c8bf;
          border-radius:8px;
          background:white;
          color:#153a35;
          font:inherit;
        }

        .coord-datetime {
          display:grid;
          grid-template-columns:1fr 1fr;
          gap:12px;
        }

        .coord-consent {
          display:flex;
          flex-direction:row;
          align-items:flex-start;
          font-weight:400;
          line-height:1.5;
        }

        .coord-consent input {
          width:18px;
          flex-shrink:0;
          margin-top:3px;
        }

        button {
          background:#14675e;
          color:white;
          border:0;
          border-radius:9px;
          padding:14px 20px;
          width:100%;
          font-size:16px;
          font-weight:700;
          cursor:pointer;
        }

        button:disabled {
          opacity:.55;
          cursor:not-allowed;
        }

        .coord-error {
          border-color:#ebc6c0;
          color:#a3322c;
          background:#fff5f3;
        }

        .coord-success {
          background:#e6f5ed;
          overflow-wrap:anywhere;
        }

        a { color:#14675e; }

        @media(max-width:500px) {
          .coord-datetime {
            grid-template-columns:1fr;
            gap:0;
          }

          .coord-header { padding:16px; }
        }
      `}</style>
    </main>
  );
}
