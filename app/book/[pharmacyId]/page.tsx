
"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useParams } from "next/navigation";

const SERVICE_NAMES: Record<string, string> = {
  family_planning:
    "💊 Family Planning & Contraception",
  immunisations:
    "💉 Immunisations",
  hiv_prep_pep:
    "🛡️ HIV PrEP & PEP",
  hpv_screening:
    "❤️ HPV Screening",
};

const DECLINE_REASONS: Record<string, string> = {
  overbooked: "Pharmacy is overbooked",
  nurse_unavailable: "Nurse not available",
  next_week: "Please reschedule to the following week",
  pharmacist_unavailable: "Pharmacist not available",
  service_unavailable: "Healthcare service unavailable",
};

type Scheme = {
  code: string;
  name: string;
  effective_from: string;
  effective_to: string | null;
};

type Config = {
  pharmacy: {
    id: string;
    name: string;
    address: string;
    services: string[];
  };
  medical_schemes: Scheme[];
  booking_enabled: boolean;
  privacy_notice_url: string | null;
  pilot: boolean;
};

type Booking = {
  id: string;
  status: string;
  requested_at: string;
  decline_reason?: string | null;
  suggested_appointment_at?: string | null;
};

function todaySA() {
  return new Date(
    Date.now() + 7200000
  ).toISOString().slice(0, 10);
}

function calculateAge(dateOfBirth: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) return null;
  const date = new Date(`${dateOfBirth}T00:00:00Z`);
  const today = todaySA();
  if (!Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== dateOfBirth ||
      dateOfBirth > today) return null;

  let age = Number(today.slice(0, 4)) - Number(dateOfBirth.slice(0, 4));
  if (today.slice(5) < dateOfBirth.slice(5)) age--;
  return age;
}

function formatAppointment(value: string) {
  return new Date(value).toLocaleString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

// Derive possible birth dates from an SA ID.
// The patient must confirm the correct century.

function birthDates(id: string): string[] {
  if (!/^\d{13}$/.test(id)) return [];

  const yy = id.slice(0, 2);
  const mm = id.slice(2, 4);
  const dd = id.slice(4, 6);

  return ["20", "19"]
    .map(century => `${century}${yy}-${mm}-${dd}`)
    .filter(value => {
      const date = new Date(
        value + "T00:00:00Z"
      );

      return (
        Number.isFinite(date.getTime()) &&
        date.toISOString().slice(0, 10) === value &&
        value <= todaySA()
      );
    });
}

function makePrivateCode() {
  const bytes = new Uint8Array(32);

  crypto.getRandomValues(bytes);

  return Array.from(bytes)
    .map(value =>
      value.toString(16).padStart(2, "0")
    )
    .join("");
}

export default function BookingPage() {
  const params =
    useParams<{ pharmacyId: string }>();

  const pharmacyId = params.pharmacyId;

  const [config, setConfig] =
    useState<Config | null>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const [identity, setIdentity] =
    useState("sa_id");

  const [documentNumber, setDocumentNumber] =
    useState("");

  const [dob, setDob] = useState("");

  const [funding, setFunding] =
    useState("doh");

  const [services, setServices] =
    useState<string[]>([]);

  const [appointmentDate, setAppointmentDate] =
    useState("");

  const [appointmentTime, setAppointmentTime] =
    useState("");

  const [slotRefresh, setSlotRefresh] = useState(0);
  const [slotResult, setSlotResult] = useState<{
    key: string;
    times: string[];
    error: string;
  } | null>(null);

  const slotKey = JSON.stringify([pharmacyId, appointmentDate, slotRefresh]);
  const currentSlots = slotResult?.key === slotKey ? slotResult : null;
  const slotsLoading = Boolean(appointmentDate && config?.booking_enabled && !currentSlots);
  const availableSlots = currentSlots?.times ?? [];
  const slotError = currentSlots?.error ?? "";
  const slotSelected = Boolean(appointmentTime && availableSlots.includes(appointmentTime));

  const [booking, setBooking] =
    useState<Booking | null>(null);

  const [privateCode, setPrivateCode] =
    useState("");

  const [copyMessage, setCopyMessage] = useState("");

  const [lookupCode, setLookupCode] =
    useState("");

  const [lookupResult, setLookupResult] =
    useState<Booking | null>(null);

  const [lookupError, setLookupError] =
    useState("");

  const [checking, setChecking] = useState(false);

  const submissionToken = useRef("");

  // ==========================================
  // LOAD PHARMACY AND MEDICAL SCHEME DIRECTORY
  // ==========================================

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError("");

      try {
        const response = await fetch(
          `/api/bookings?pharmacy_id=${encodeURIComponent(pharmacyId)}`,
          { cache: "no-store" }
        );

        const data = await response.json();

        if (!response.ok || !data.success) {
          throw new Error(
            data.error ||
            "Unable to load pharmacy."
          );
        }

        if (!cancelled) {
          setConfig(data);
        }

      } catch (e) {
        if (!cancelled) {
          setError(
            e instanceof Error
              ? e.message
              : "Unable to load booking form."
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [pharmacyId]);

  // ==========================================
  // LIVE APPOINTMENT AVAILABILITY
  // ==========================================

  useEffect(() => {
    if (!appointmentDate || !config?.booking_enabled || booking) return;

    const controller = new AbortController();
    let cancelled = false;

    async function loadSlots() {
      try {
        const query = new URLSearchParams({
          pharmacy_id: pharmacyId,
          date: appointmentDate,
        });
        const response = await fetch(`/api/bookings?${query.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await response.json();

        if (!response.ok || !data.success || !Array.isArray(data.available_slots)) {
          throw new Error(
            typeof data.error === "string" ? data.error : "Unable to load appointment times."
          );
        }
        if (data.pharmacy_id !== pharmacyId || data.date !== appointmentDate) {
          throw new Error("Appointment availability did not match the selected date.");
        }
        const times = [...new Set<string>(
          data.available_slots.filter((value: unknown): value is string =>
            typeof value === "string" && /^([01]\d|2[0-3]):(00|30)$/.test(value)
          )
        )].sort();

        if (!cancelled) {
          setSlotResult({ key: slotKey, times, error: "" });
          setAppointmentTime(current => times.includes(current) ? current : "");
        }
      } catch (e) {
        if (!cancelled) {
          setSlotResult({
            key: slotKey,
            times: [],
            error: e instanceof Error ? e.message : "Unable to load appointment times.",
          });
          setAppointmentTime("");
        }
      }
    }

    void loadSlots();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [pharmacyId, appointmentDate, slotKey, config?.booking_enabled, booking]);

  function changeAppointmentDate(value: string) {
    setAppointmentDate(value);
    setAppointmentTime("");
    setSlotResult(null);
  }

  function refreshAppointmentSlots() {
    setSlotResult(null);
    setSlotRefresh(current => current + 1);
  }

  // ==========================================
  // IDENTIFICATION TYPE
  // ==========================================

  function changeIdentity(value: string) {
    setIdentity(value);
    setDocumentNumber("");
    setDob("");
  }

  function changeDocument(value: string) {
    if (identity === "sa_id") {
      const cleaned =
        value.replace(/\D/g, "").slice(0, 13);

      setDocumentNumber(cleaned);

      const dates = birthDates(cleaned);

      // If both centuries are possible, ask the patient to choose.
      setDob(dates.length === 1 ? dates[0] : "");

    } else {
      setDocumentNumber(value.toUpperCase());
    }
  }

  // ==========================================
  // MULTIPLE HEALTHCARE SERVICES
  // ==========================================

  function toggleService(service: string) {
    setServices(current =>
      current.includes(service)
        ? current.filter(item => item !== service)
        : [...current, service]
    );
  }

  // ==========================================
  // SUBMIT APPOINTMENT REQUEST
  // ==========================================

  async function submit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (saving || !config?.booking_enabled) return;

    setError("");

    if (!services.length) {
      setError(
        "Select at least one healthcare service."
      );
      return;
    }

    if (calculateAge(dob) === null) {
      setError("Enter a valid date of birth.");
      return;
    }

    if (identity === "sa_id" && !birthDates(documentNumber).includes(dob)) {
      setError("Select the correct date of birth for the ID entered.");
      return;
    }

    const form = new FormData(
      event.currentTarget
    );

    if (!slotSelected) {
      setError("Select an available appointment time first.");
      return;
    }

    const requestedTime = new Date(
      `${appointmentDate}T${appointmentTime}:00+02:00`
    ).getTime();

    if (!Number.isFinite(requestedTime) || requestedTime < Date.now() + 30 * 60 * 1000) {
      setError("Please select an appointment at least 30 minutes in advance.");
      return;
    }

    if (funding === "medical_aid" &&
        !availableSchemes.some(scheme => scheme.code === form.get("medical_scheme_code"))) {
      setError("Select a medical scheme available on the requested appointment date.");
      return;
    }

    if (form.get("privacy") !== "on") {
      setError("Please acknowledge the patient privacy notice.");
      return;
    }

    if (!submissionToken.current) {
      submissionToken.current = makePrivateCode();
    }

    const token = submissionToken.current;

    setSaving(true);

    try {
      const response = await fetch(
        "/api/bookings",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            action: "create",
            pharmacy_id: pharmacyId,
            tracking_token: token,

            first_name:
              form.get("first_name"),

            surname:
              form.get("surname"),

            document_type: identity,

            document_number:
              identity === "no_identity"
                ? null
                : documentNumber,

            passport_country:
              identity === "passport"
                ? form.get("passport_country")
                : "",

            date_of_birth: dob,

            mobile_number:
              form.get("mobile_number"),

            email:
              form.get("email"),

            funding_type: funding,

            doh_folder_number:
              form.get("doh_folder_number"),

            medical_scheme_code:
              form.get("medical_scheme_code"),

            medical_aid_number:
              form.get("medical_aid_number"),

            dependent_code:
              form.get("dependent_code"),

            services,

            appointment_date:
              appointmentDate,

            appointment_time:
              appointmentTime,

            privacy_acknowledged:
              form.get("privacy") === "on",
          }),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error ||
          "Unable to save appointment."
        );
      }

      setBooking(data.booking);
      setPrivateCode(token);
      setCopyMessage("");
      setLookupCode(token);

      // Clear sensitive registration data.

      setDocumentNumber("");
      setDob("");

      submissionToken.current = "";

      window.scrollTo({
        top: 0,
        behavior: "smooth",
      });

    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Unable to submit appointment."
      );

    } finally {
      setSaving(false);
    }
  }

  // ==========================================
  // PRIVATE BOOKING STATUS LOOKUP
  // ==========================================

  async function checkBooking(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (checking) return;

    setChecking(true);
    setLookupError("");
    setLookupResult(null);

    try {
      const response = await fetch(
        "/api/bookings",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            action: "status",
            pharmacy_id: pharmacyId,
            tracking_token:
              lookupCode.trim().toLowerCase(),
          }),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error ||
          "Unable to check booking."
        );
      }

      setLookupResult(data.booking);

    } catch (e) {
      setLookupError(
        e instanceof Error
          ? e.message
          : "Unable to check appointment."
      );

    } finally {
      setChecking(false);
    }
  }

  async function copyTrackingCode() {
    try {
      await navigator.clipboard.writeText(privateCode);
      setCopyMessage("Tracking code copied. Keep it private.");
    } catch {
      setCopyMessage("Please select and copy the code manually.");
    }
  }

  const availableSchemes =
    config?.medical_schemes.filter(scheme => {
      const date = appointmentDate || todaySA();

      return (
        scheme.effective_from <= date &&
        (!scheme.effective_to ||
          scheme.effective_to >= date)
      );
    }) || [];

  const possibleBirthDates =
    birthDates(documentNumber);

  const patientAge = calculateAge(dob);

  return (
    <main className="booking-page">

      <a href="/">← Find another pharmacy</a>

      <div className="booking-header" role="banner">
        <h1>PharmacyAppointments</h1>
        <p>South Africa · Patient Booking</p>
      </div>

      {loading && (
        <p>Loading pharmacy details...</p>
      )}

      {config && (
        <section className="panel pharmacy-summary">
          <small>Selected pharmacy</small>
          <h2>{config.pharmacy.name}</h2>
          <p>{config.pharmacy.address}</p>
        </section>
      )}

      {config?.pilot && (
        <div className="notice">
          Pilot environment. Use test patient
          information only.
        </div>
      )}

      {booking && (
        <section className="panel">

          <h2>Appointment request received</h2>

          <div className="notice">
            Status: {booking.status.toUpperCase()}
          </div>

          <p>
            Appointment:{" "}
            {formatAppointment(
              booking.requested_at
            )}
          </p>

          <p>
            Your booking reference:
          </p>

          <strong>{booking.id}</strong>

          <h3>Private booking tracking code</h3>

          <textarea
            aria-label="Private booking tracking code"
            value={privateCode}
            readOnly
            rows={3}
          />

          <button
            type="button"
            className="primary"
            onClick={copyTrackingCode}
          >
            Copy private tracking code
          </button>

          {copyMessage && <small role="status">{copyMessage}</small>}

          <p>
            Save this code securely. You will need
            it to check your appointment status.
            Do not share it with other people.
            If no contact details were provided,
            use this code to check for updates.
          </p>

          <p>
            This is an appointment request,
            not a confirmed appointment.
          </p>

        </section>
      )}

      {!booking &&
        config &&
        !config.booking_enabled && (
          <div className="notice">
            Online appointments are not yet
            available at this pharmacy.
            Please contact the pharmacy directly.
          </div>
        )}

      {!booking && config?.booking_enabled && (

        <form onSubmit={submit}>

          {/* PATIENT REGISTRATION */}

          <section className="panel">

            <h2>1. Patient registration</h2>

            <div className="two-columns">

              <label>
                First name *
                <input
                  name="first_name"
                  required
                  maxLength={100}
                />
              </label>

              <label>
                Surname *
                <input
                  name="surname"
                  required
                  maxLength={100}
                />
              </label>

            </div>

            <label>
              Identification type *

              <select
                value={identity}
                onChange={e =>
                  changeIdentity(e.target.value)
                }
              >
                <option value="sa_id">
                  South African ID number
                </option>

                <option value="passport">
                  Passport number
                </option>

                <option value="no_identity">
                  No identity available
                </option>
              </select>
            </label>

            {identity === "sa_id" && (
              <label>
                South African ID number *

                <input
                  inputMode="numeric"
                  value={documentNumber}
                  onChange={e =>
                    changeDocument(e.target.value)
                  }
                  maxLength={13}
                  pattern="[0-9]{13}"
                  required
                />

              </label>
            )}

            {identity === "passport" && (
              <>
                <label>
                  Passport number *

                  <input
                    value={documentNumber}
                    onChange={e =>
                      changeDocument(e.target.value)
                    }
                    maxLength={50}
                    required
                  />
                </label>

                <label>
                  Country of passport issue *

                  <input
                    name="passport_country"
                    required
                    maxLength={100}
                  />
                </label>
              </>
            )}

            {identity === "no_identity" && (
              <div className="notice">
                No ID or passport is required.
                An internal patient reference will
                be created after identity details
                are checked by clinic staff.
              </div>
            )}

            {identity === "sa_id" ? (
              <>
                <label>
                  Date of birth *

                  <select
                    value={dob}
                    onChange={e =>
                      setDob(e.target.value)
                    }
                    required
                  >
                    <option value="">
                      {possibleBirthDates.length
                        ? "Select correct date of birth"
                        : "Enter valid ID first"}
                    </option>

                    {possibleBirthDates.map(date => (
                      <option
                        key={date}
                        value={date}
                      >
                        {date}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="check-row">
                  <input
                    key={documentNumber + dob}
                    type="checkbox"
                    required
                  />
                  I confirm the date of birth is correct.
                </label>
              </>
            ) : (
              <label>
                Date of birth *

                <input
                  type="date"
                  value={dob}
                  max={todaySA()}
                  onChange={e =>
                    setDob(e.target.value)
                  }
                  required
                />
              </label>
            )}

            {patientAge !== null && (
              <div className="age-display" aria-live="polite">
                Patient age: <strong>{patientAge} {patientAge === 1 ? "year" : "years"}</strong>
              </div>
            )}

            <div className="two-columns">

              <label>
                Mobile number (optional)

                <input
                  type="tel"
                  name="mobile_number"
                  maxLength={30}
                />
              </label>

              <label>
                Email address (optional)

                <input
                  type="email"
                  name="email"
                  maxLength={254}
                />
              </label>

            </div>

            <small>
              We recommend providing a mobile number or email address
              so the pharmacy can contact you. If neither is available,
              you can still request an appointment and check its status
              using your private tracking code.
            </small>

          </section>

          {/* FUNDING TYPE */}

          <section className="panel">

            <h2>2. Patient funding details</h2>

            <label>
              Funding type *

              <select
                value={funding}
                onChange={e =>
                  setFunding(e.target.value)
                }
              >
                <option value="doh">
                  Department of Health (DOH)
                </option>

                <option value="medical_aid">
                  Medical aid
                </option>

              </select>

            </label>

            {funding === "doh" ? (
              <label>
                DOH folder number (if available)

                <input
                  name="doh_folder_number"
                  maxLength={100}
                />
              </label>
            ) : (
              <>
                <label>
                  Medical scheme *

                  <select
                    name="medical_scheme_code"
                    defaultValue=""
                    required
                  >
                    <option value="">
                      Select medical scheme
                    </option>

                    {availableSchemes.map(scheme => (
                      <option
                        key={scheme.code}
                        value={scheme.code}
                      >
                        {scheme.name}
                      </option>
                    ))}
                  </select>

                </label>

                <label>
                  Medical aid membership number *

                  <input
                    name="medical_aid_number"
                    maxLength={100}
                    required
                  />
                </label>

                <label>
                  Dependent code (optional)

                  <input
                    name="dependent_code"
                    maxLength={20}
                  />
                </label>

                <small>
                  Medical aid coverage is subject
                  to scheme rules and verification.
                </small>

              </>
            )}

          </section>

          {/* HEALTHCARE SERVICES */}

          <section className="panel">

            <h2>3. Select healthcare services</h2>

            <p>
              Select one or more available
              healthcare services.
            </p>

            {config.pharmacy.services.map(service => (
              <label
                className={
                  "service-option " +
                  (services.includes(service)
                    ? "selected"
                    : "")
                }
                key={service}
              >
                <input
                  type="checkbox"
                  checked={
                    services.includes(service)
                  }
                  onChange={() =>
                    toggleService(service)
                  }
                />

                <span>
                  {SERVICE_NAMES[service] || service}
                </span>
              </label>
            ))}

            {services.includes("hiv_prep_pep") && (
              <div className="urgent">
                If you need HIV PEP after a
                possible exposure, seek urgent
                care immediately. PEP must be
                started as soon as possible and
                within 72 hours. Do not wait for
                booking confirmation.
              </div>
            )}

          </section>

          {/* DATE AND TIME */}

          <section className="panel">

            <h2>4. Preferred appointment</h2>

            <div className="two-columns">

              <label>
                Appointment date *

                <input
                  type="date"
                  min={todaySA()}
                  value={appointmentDate}
                  onChange={e => changeAppointmentDate(e.target.value)}
                  disabled={saving}
                  required
                />
              </label>

              <label>
                Available appointment time *

                <select
                  value={slotSelected ? appointmentTime : ""}
                  onChange={e => setAppointmentTime(e.target.value)}
                  disabled={saving || !appointmentDate || slotsLoading || !availableSlots.length}
                  required
                >
                  <option value="">
                    {!appointmentDate ? "Select a date first" :
                      slotsLoading ? "Loading available times..." :
                      slotError ? "Unable to load times" :
                      !availableSlots.length ? "No available times" : "Select a time"}
                  </option>
                  {availableSlots.map(time => (
                    <option key={time} value={time}>{time}</option>
                  ))}
                </select>
              </label>

            </div>

            <div aria-live="polite">
              {slotsLoading && <p>Checking pharmacy availability...</p>}
              {slotError && <div className="error" role="alert">{slotError}</div>}
              {appointmentDate && currentSlots && !slotError && !availableSlots.length && (
                <div className="notice">No appointments are available on this date. Please select another date.</div>
              )}
              {appointmentDate && currentSlots && !slotError && availableSlots.length > 0 && (
                <small>{availableSlots.length} available 30-minute appointment times.</small>
              )}
            </div>

            {appointmentDate && (
              <button type="button" className="refresh-slots" onClick={refreshAppointmentSlots}
                disabled={saving || slotsLoading}>
                Refresh available times
              </button>
            )}

            <small>
              Monday to Friday: 10:00–17:00. Saturday: 09:00–13:00. Sunday: closed.
              Times are shown in South African local time and must be booked at least
              30 minutes in advance. Availability may change before submission.
              The pharmacy must accept your request before it is confirmed.
            </small>

          </section>

          {/* PRIVACY NOTICE */}

          <section className="panel">

            <h2>5. Confirm appointment request</h2>

            <label className="check-row">
              <input
                type="checkbox"
                name="privacy"
                required
              />

              <span>
                I have read the{" "}
                <a
                  href={
                    config.privacy_notice_url || "/privacy"
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  patient privacy notice
                </a>
                {" "}and confirm that I am the
                patient or authorised to book
                on the patient's behalf.
              </span>
            </label>

            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}

            <button
              className="primary"
              type="submit"
              disabled={
                saving ||
                services.length === 0 ||
                !slotSelected
              }
            >
              {saving
                ? "Submitting appointment..."
                : "Submit appointment request"}
            </button>

            <small>
              Your appointment is pending until
              accepted by the pharmacy.
            </small>

          </section>

        </form>
      )}

      {!config && !loading && error && (
        <div className="error">{error}</div>
      )}

      {/* RETURNING PATIENT BOOKING LOOKUP */}

      <section className="panel">

        <h2>Check an existing appointment</h2>

        <p>
          Enter the private booking code you
          received when submitting your request.
        </p>

        <form onSubmit={checkBooking}>

          <label>
            Private booking code

            <input
              value={lookupCode}
              onChange={e =>
                setLookupCode(e.target.value)
              }
              autoComplete="off"
              required
              maxLength={64}
              minLength={64}
              pattern="[0-9a-fA-F]{64}"
              title="Enter the 64-character private tracking code."
            />
          </label>

          <button
            type="submit"
            className="primary"
            disabled={checking}
          >
            {checking
              ? "Checking..."
              : "Check appointment status"}
          </button>

        </form>

        {lookupError && (
          <div className="error" role="alert">
            {lookupError}
          </div>
        )}

        {lookupResult && (
          <div className="notice">

            <h3>
              Status:{" "}
              {lookupResult.status.toUpperCase()}
            </h3>

            <p>
              Appointment:{" "}
              {formatAppointment(
                lookupResult.requested_at
              )}
            </p>

            {lookupResult.decline_reason && (
              <p>
                Reason:{" "}
                {DECLINE_REASONS[
                  lookupResult.decline_reason
                ] || "Contact pharmacy"}
              </p>
            )}

            {lookupResult.suggested_appointment_at && (
              <p>
                Suggested alternative:{" "}
                {formatAppointment(
                  lookupResult
                    .suggested_appointment_at
                )}
              </p>
            )}

          </div>
        )}

      </section>

      <footer>
        PharmacyAppointments South Africa
      </footer>

      <style jsx>{`
        .booking-page {
          box-sizing: border-box;
          width: 100%;
          max-width: 900px;
          margin: auto;
          padding: 24px;
          font-family: Arial, sans-serif;
          color: #203b39;
        }

        .booking-header {
          position: static !important;
          inset: auto !important;
          z-index: auto !important;
          transform: none !important;
          box-sizing: border-box;
          background: #14675e;
          color: white;
          padding: 24px;
          border-radius: 16px;
          margin: 20px 0;
        }

        .booking-header h1 {
          margin: 0;
          font-size: 28px;
        }

        .booking-header p {
          color: #e5f5f2;
          margin: 8px 0 0;
        }

        .pharmacy-summary h2 {
          margin: 8px 0;
        }

        .age-display {
          background: #edf6f3;
          padding: 12px;
          border-radius: 8px;
          margin: 14px 0;
          overflow-wrap: anywhere;
        }

        .panel {
          border: 1px solid #d9e6e3;
          border-radius: 14px;
          padding: 24px;
          margin: 18px 0;
          background: white;
          color: #203b39;
        }

        h2 {
          margin-top: 0;
          font-size: 21px;
        }

        label {
          display: block;
          margin: 14px 0;
          font-weight: 600;
        }

        input:not([type="checkbox"]),
        select,
        textarea {
          display: block;
          box-sizing: border-box;
          width: 100%;
          padding: 12px;
          margin-top: 8px;
          border: 1px solid #bfd3cf;
          border-radius: 8px;
          background: white;
          color: #203b39;
          font: inherit;
        }

        input[type="checkbox"] {
          width: 20px;
          height: 20px;
          flex-shrink: 0;
        }

        .two-columns {
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
          gap: 16px;
        }

        .service-option,
        .check-row {
          display: flex;
          align-items: center;
          gap: 12px;
        }

        .service-option {
          border: 1px solid #d9e6e3;
          border-radius: 10px;
          padding: 14px;
          cursor: pointer;
        }

        .service-option.selected {
          background: #e4f4ef;
          border-color: #14675e;
        }

        .primary {
          width: 100%;
          background: #14675e;
          color: white;
          border: 0;
          border-radius: 10px;
          padding: 15px;
          margin: 12px 0;
          font-size: 16px;
          font-weight: 600;
          cursor: pointer;
        }

        .refresh-slots {
          background: white;
          color: #14675e;
          border: 1px solid #14675e;
          border-radius: 8px;
          padding: 10px 14px;
          margin: 10px 0;
          cursor: pointer;
          font: inherit;
        }

        .refresh-slots:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .primary:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .notice {
          background: #edf6f3;
          border-left: 4px solid #14675e;
          border-radius: 8px;
          padding: 16px;
          margin: 16px 0;
          overflow-wrap: anywhere;
        }

        .urgent,
        .error {
          background: #fff0ef;
          color: #922c24;
          border-radius: 8px;
          padding: 15px;
          margin: 12px 0;
        }

        small {
          display: block;
          color: #536b68;
          line-height: 1.5;
        }

        footer {
          padding: 24px;
          text-align: center;
          color: #536b68;
        }

        @media (max-width: 640px) {
          .booking-page {
            padding: 12px;
          }

          .two-columns {
            grid-template-columns: 1fr;
            gap: 0;
          }

          .panel {
            padding: 16px;
          }
        }
      `}</style>

    </main>
  );
}
