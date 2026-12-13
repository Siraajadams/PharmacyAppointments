
"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import Link from "next/link";
import { useParams } from "next/navigation";

import {
  PatientAge,
  AppointmentFields,
  calculateAge,
} from "./BookingFields";

// ============================================
// TYPES
// ============================================

type Pharmacy = {
  id: string;
  name: string;
  address: string;
  services: string[];
};

type MedicalScheme = {
  code: string;
  name: string;
};

type BookingInfo = {
  success: boolean;
  pharmacy: Pharmacy;
  medical_schemes: MedicalScheme[];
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

const SERVICE_NAMES: Record<string, string> = {
  family_planning: "💊 Family Planning",
  immunisations: "💉 Immunisations",
  hiv_prep_pep: "🛡️ HIV PrEP & PEP",
  hpv_screening: "❤️ HPV Screening",
};

// ============================================
// DATE HELPERS
// ============================================

function todaySA() {
  return new Date(
    Date.now() + 2 * 60 * 60 * 1000
  ).toISOString().slice(0, 10);
}

function datesFromID(id: string) {
  if (!/^\d{13}$/.test(id)) return [];

  const yy = id.slice(0, 2);
  const mm = id.slice(2, 4);
  const dd = id.slice(4, 6);

  return [
    `20${yy}-${mm}-${dd}`,
    `19${yy}-${mm}-${dd}`,
  ].filter(
    (date) => calculateAge(date) !== null
  );
}

function validSAID(id: string, dob: string) {
  if (!/^\d{13}$/.test(id)) return false;

  if (!datesFromID(id).includes(dob)) {
    return false;
  }

  let sum = 0;

  for (let i = 0; i < id.length; i++) {
    let digit = Number(id[i]);

    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }

    sum += digit;
  }

  return sum % 10 === 0;
}

function formatAppointment(value: string) {
  const date = new Date(value);

  if (!Number.isFinite(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("en-ZA", {
    timeZone: "Africa/Johannesburg",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

// ============================================
// PRIVATE BOOKING CODE
// ============================================

function generateTrackingToken() {
  const bytes = new Uint8Array(32);

  window.crypto.getRandomValues(bytes);

  return Array.from(bytes)
    .map((byte) =>
      byte.toString(16).padStart(2, "0")
    )
    .join("");
}

// ============================================
// MAIN PAGE
// ============================================

export default function BookingPage() {
  const params = useParams();

  const pharmacyId =
    typeof params?.pharmacyId === "string"
      ? params.pharmacyId
      : "";

  if (!pharmacyId) {
    return (
      <main style={{ padding: 30 }}>
        <h2>Pharmacy not found</h2>
        <Link href="/">Find another pharmacy</Link>
      </main>
    );
  }

  return (
    <PatientBooking
      key={pharmacyId}
      pharmacyId={pharmacyId}
    />
  );
}

// ============================================
// PATIENT BOOKING
// ============================================

function PatientBooking({
  pharmacyId,
}: {
  pharmacyId: string;
}) {

  const [info, setInfo] =
    useState<BookingInfo | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Patient identification

  const [documentType, setDocumentType] =
    useState("sa_id");

  const [documentNumber, setDocumentNumber] =
    useState("");

  const [dateOfBirth, setDateOfBirth] =
    useState("");

  const [dobConfirmed, setDobConfirmed] =
    useState(false);

  // Funding and services

  const [fundingType, setFundingType] =
    useState("doh");

  const [services, setServices] =
    useState<string[]>([]);

  // Appointment

  const [appointmentDate, setAppointmentDate] =
    useState("");

  const [appointmentTime, setAppointmentTime] =
    useState("");

  const [slotRefresh, setSlotRefresh] =
    useState(0);

  // Privacy and submission

  const [privacyAccepted, setPrivacyAccepted] =
    useState(false);

  const [saving, setSaving] = useState(false);

  const [booking, setBooking] =
    useState<Booking | null>(null);

  const [privateCode, setPrivateCode] =
    useState("");

  const [uncertain, setUncertain] =
    useState(false);

  const pendingPayload =
    useRef<Record<string, unknown> | null>(null);

  const submitting = useRef(false);

  // Appointment tracking

  const [trackingCode, setTrackingCode] =
    useState("");

  const [trackingBusy, setTrackingBusy] =
    useState(false);

  const [trackingError, setTrackingError] =
    useState("");

  const [trackedBooking, setTrackedBooking] =
    useState<Booking | null>(null);

  // ==========================================
  // LOAD PHARMACY
  // ==========================================

  useEffect(() => {
    const controller = new AbortController();

    async function loadPharmacy() {
      try {

        const response = await fetch(
          `/api/bookings?pharmacy_id=${encodeURIComponent(pharmacyId)}`,
          {
            cache: "no-store",
            signal: controller.signal,
          }
        );

        const data = await response.json();

        if (!response.ok || !data.success) {
          throw new Error(
            data.error ||
            "Unable to load pharmacy information."
          );
        }

        if (!controller.signal.aborted) {
          setInfo(data);
        }

      } catch (err) {

        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load pharmacy."
          );
        }

      } finally {

        if (!controller.signal.aborted) {
          setLoading(false);
        }

      }
    }

    void loadPharmacy();

    return () => controller.abort();

  }, [pharmacyId]);

  // ==========================================
  // IDENTIFICATION AND DOB
  // ==========================================

  function changeDocumentType(value: string) {
    setDocumentType(value);
    setDocumentNumber("");
    setDateOfBirth("");
    setDobConfirmed(false);
  }

  function changeDocumentNumber(value: string) {

    const cleaned =
      documentType === "sa_id"
        ? value.replace(/\D/g, "").slice(0, 13)
        : value.toUpperCase();

    setDocumentNumber(cleaned);
    setDobConfirmed(false);

    if (documentType === "sa_id") {

      const candidates = datesFromID(cleaned);

      setDateOfBirth((current) =>
        candidates.includes(current)
          ? current
          : candidates[0] || ""
      );

    }
  }

  function changeDOB(value: string) {
    setDateOfBirth(value);
    setDobConfirmed(false);
  }

  // ==========================================
  // SELECT HEALTHCARE SERVICES
  // ==========================================

  function toggleService(service: string) {
    setServices((current) =>
      current.includes(service)
        ? current.filter((item) => item !== service)
        : [...current, service]
    );
  }

  // ==========================================
  // REFRESH APPOINTMENT SLOTS
  // ==========================================

  function refreshSlots() {
    setAppointmentTime("");
    setSlotRefresh((current) => current + 1);
  }

  // ==========================================
  // SEND BOOKING TO API
  // ==========================================

  async function sendBooking(
    payload: Record<string, unknown>
  ) {

    if (submitting.current) return;

    submitting.current = true;

    const wasUncertain = uncertain;

    pendingPayload.current = payload;

    const token = String(payload.tracking_token);

    setPrivateCode(token);
    setSaving(true);
    setError("");

    try {

      const response = await fetch(
        "/api/bookings",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
          cache: "no-store",
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {

        if (
          response.status >= 500 ||
          wasUncertain
        ) {

          setUncertain(true);
          setTrackingCode(token);

          setError(
            "Booking confirmation is uncertain. Check your booking status using your private code before creating another request."
          );

          return;
        }

        pendingPayload.current = null;
        setPrivateCode("");

        refreshSlots();

        setError(
          data.error ||
          "Unable to submit appointment."
        );

        return;
      }

      if (!data.booking) {
        throw new Error("Booking result unavailable.");
      }

      setBooking(data.booking);
      setTrackingCode(token);
      setUncertain(false);

      pendingPayload.current = null;

      setDocumentNumber("");
      setDateOfBirth("");
      setDobConfirmed(false);
      setPrivacyAccepted(false);
      setServices([]);

      refreshSlots();

    } catch {

      setUncertain(true);
      setTrackingCode(token);

      setError(
        "Unable to confirm the booking response. Save your private booking code and check the appointment status or retry the same request."
      );

    } finally {

      setSaving(false);
      submitting.current = false;

    }
  }

  // ==========================================
  // SUBMIT PATIENT REGISTRATION
  // ==========================================

  async function submitBooking(
    event: FormEvent<HTMLFormElement>
  ) {

    event.preventDefault();

    if (submitting.current || uncertain) return;

    setError("");

    if (!info?.booking_enabled) {
      setError("Online bookings are unavailable.");
      return;
    }

    const age = calculateAge(dateOfBirth);

    if (age === null) {
      setError("Enter a valid date of birth.");
      return;
    }

    if (!dobConfirmed) {
      setError("Please confirm the date of birth.");
      return;
    }

    if (
      documentType === "sa_id" &&
      !validSAID(documentNumber, dateOfBirth)
    ) {
      setError(
        "Invalid South African ID number or date of birth."
      );
      return;
    }

    if (services.length === 0) {
      setError(
        "Please select at least one healthcare service."
      );
      return;
    }

    const form = new FormData(event.currentTarget);

    const get = (name: string) =>
      String(form.get(name) || "").trim();

    // BookingFields supplies this hidden field
    // only when the selected slot is available.

    const selectedTime =
      get("appointment_time");

    if (
      !appointmentDate ||
      !appointmentTime ||
      selectedTime !== appointmentTime
    ) {
      setError(
        "Please select an available appointment date and time."
      );
      return;
    }

    const appointment = new Date(
      `${appointmentDate}T${appointmentTime}:00+02:00`
    );

    if (
      !Number.isFinite(appointment.getTime()) ||
      appointment.getTime() <
        Date.now() + 30 * 60 * 1000
    ) {

      refreshSlots();

      setError(
        "Appointments must be booked at least 30 minutes in advance. Please select another time."
      );

      return;
    }

    if (!privacyAccepted) {
      setError(
        "Please acknowledge the patient privacy notice."
      );
      return;
    }

    const payload = {
      action: "create",

      pharmacy_id: pharmacyId,

      tracking_token: generateTrackingToken(),

      first_name: get("first_name"),

      surname: get("surname"),

      document_type: documentType,

      document_number:
        documentType === "no_identity"
          ? ""
          : documentNumber,

      passport_country:
        documentType === "passport"
          ? get("passport_country")
          : "",

      date_of_birth: dateOfBirth,

      mobile_number: get("mobile_number"),

      email: get("email"),

      funding_type: fundingType,

      doh_folder_number:
        fundingType === "doh"
          ? get("doh_folder_number")
          : "",

      medical_scheme_code:
        fundingType === "medical_aid"
          ? get("medical_scheme_code")
          : "",

      medical_aid_number:
        fundingType === "medical_aid"
          ? get("medical_aid_number")
          : "",

      dependent_code:
        fundingType === "medical_aid"
          ? get("dependent_code")
          : "",

      services,

      appointment_date: appointmentDate,

      appointment_time: appointmentTime,

      privacy_acknowledged: privacyAccepted,
    };

    await sendBooking(payload);
  }

  // ==========================================
  // CHECK EXISTING APPOINTMENT
  // ==========================================

  async function checkBooking(
    event: FormEvent<HTMLFormElement>
  ) {

    event.preventDefault();

    if (trackingBusy) return;

    setTrackingError("");
    setTrackedBooking(null);

    const token =
      trackingCode.trim().toLowerCase();

    if (!/^[a-f0-9]{64}$/.test(token)) {

      setTrackingError(
        "Enter your valid private booking code."
      );

      return;
    }

    setTrackingBusy(true);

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
            tracking_token: token,
          }),
          cache: "no-store",
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error ||
          "Unable to check appointment status."
        );
      }

      if (!data.booking) {
        throw new Error("Booking not found.");
      }

      setTrackedBooking(data.booking);

      if (uncertain && token === privateCode) {

        setBooking(data.booking);
        setUncertain(false);
        setError("");

        pendingPayload.current = null;

      }

    } catch (err) {

      setTrackingError(
        err instanceof Error
          ? err.message
          : "Unable to check appointment."
      );

    } finally {

      setTrackingBusy(false);

    }
  }

  const dobOptions =
    documentType === "sa_id"
      ? datesFromID(documentNumber)
      : [];

  // ==========================================
  // PAGE DESIGN
  // ==========================================

  return (

    <main className="booking-page">

      <div className="container">

        <Link href="/" className="back-link">
          ← Find another pharmacy
        </Link>

        <header className="hero">

          <h1>PharmacyAppointments</h1>

          <p>South Africa · Patient Booking</p>

        </header>

        {loading && (
          <div className="panel">
            Loading pharmacy information...
          </div>
        )}

        {info && (

          <>

            <section className="panel">

              <h2>{info.pharmacy.name}</h2>

              <p className="muted">
                {info.pharmacy.address}
              </p>

            </section>

            {info.pilot && (

              <div className="notice">
                Pilot environment. Use test
                patient information only.
              </div>

            )}

            {!info.booking_enabled && (

              <div className="notice">
                Online appointments are not yet
                available at this pharmacy.
                Please contact the pharmacy directly.
              </div>

            )}

            {info.booking_enabled && !booking && (

              <form onSubmit={submitBooking}>

                <fieldset disabled={saving || uncertain}>

                  {/* PATIENT REGISTRATION */}

                  <section className="panel">

                    <h2>1. Patient registration</h2>

                    <div className="grid">

                      <label>

                        First name *

                        <input
                          name="first_name"
                          required
                          maxLength={100}
                          autoComplete="off"
                        />

                      </label>

                      <label>

                        Surname *

                        <input
                          name="surname"
                          required
                          maxLength={100}
                          autoComplete="off"
                        />

                      </label>

                    </div>

                    <label>

                      Identification type *

                      <select
                        value={documentType}
                        onChange={(e) =>
                          changeDocumentType(
                            e.target.value
                          )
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

                    {documentType !== "no_identity" && (

                      <label>

                        {documentType === "sa_id"
                          ? "South African ID number *"
                          : "Passport number *"}

                        <input
                          required
                          value={documentNumber}
                          maxLength={
                            documentType === "sa_id"
                              ? 13
                              : 50
                          }
                          inputMode={
                            documentType === "sa_id"
                              ? "numeric"
                              : "text"
                          }
                          autoComplete="off"
                          onChange={(e) =>
                            changeDocumentNumber(
                              e.target.value
                            )
                          }
                        />

                      </label>

                    )}

                    {documentType === "passport" && (

                      <label>

                        Passport country of issue *

                        <input
                          name="passport_country"
                          required
                          maxLength={100}
                        />

                      </label>

                    )}

                    <label>

                      Date of birth *

                      <input
                        type="date"
                        required
                        value={dateOfBirth}
                        max={todaySA()}
                        onChange={(e) =>
                          changeDOB(e.target.value)
                        }
                      />

                    </label>

                    {dobOptions.length > 1 && (

                      <label>

                        Select the correct birth year

                        <select
                          value={dateOfBirth}
                          onChange={(e) =>
                            changeDOB(e.target.value)
                          }
                        >

                          {dobOptions.map((date) => (

                            <option
                              key={date}
                              value={date}
                            >
                              {date}
                            </option>

                          ))}

                        </select>

                      </label>

                    )}

                    {/* AUTOMATIC AGE */}

                    <PatientAge
                      dateOfBirth={dateOfBirth}
                    />

                    <label className="check">

                      <input
                        type="checkbox"
                        required
                        checked={dobConfirmed}
                        onChange={(e) =>
                          setDobConfirmed(
                            e.target.checked
                          )
                        }
                      />

                      <span>
                        I confirm the date of birth
                        is correct.
                      </span>

                    </label>

                    <div className="grid">

                      <label>

                        Mobile number (optional)

                        <input
                          name="mobile_number"
                          type="tel"
                          maxLength={30}
                        />

                      </label>

                      <label>

                        Email address (optional)

                        <input
                          name="email"
                          type="email"
                          maxLength={254}
                        />

                      </label>

                    </div>

                  </section>

                  {/* HEALTHCARE FUNDING */}

                  <section className="panel">

                    <h2>2. Healthcare funding</h2>

                    <label>

                      Funding type *

                      <select
                        value={fundingType}
                        onChange={(e) =>
                          setFundingType(
                            e.target.value
                          )
                        }
                      >

                        <option value="doh">
                          Department of Health
                        </option>

                        <option value="medical_aid">
                          Medical Aid
                        </option>

                      </select>

                    </label>

                    {fundingType === "doh" && (

                      <label>

                        Department of Health
                        folder number (optional)

                        <input
                          name="doh_folder_number"
                          maxLength={100}
                        />

                      </label>

                    )}

                    {fundingType === "medical_aid" && (

                      <>

                        <label>

                          Medical scheme *

                          <select
                            name="medical_scheme_code"
                            required
                            defaultValue=""
                          >

                            <option value="">
                              Select medical scheme
                            </option>

                            {info.medical_schemes.map(
                              (scheme) => (

                                <option
                                  key={scheme.code}
                                  value={scheme.code}
                                >
                                  {scheme.name}
                                </option>

                              )
                            )}

                          </select>

                        </label>

                        <div className="grid">

                          <label>

                            Membership number *

                            <input
                              name="medical_aid_number"
                              required
                              maxLength={100}
                            />

                          </label>

                          <label>

                            Dependent code

                            <input
                              name="dependent_code"
                              maxLength={20}
                            />

                          </label>

                        </div>

                      </>

                    )}

                  </section>

                  {/* HEALTHCARE SERVICES */}

                  <section className="panel">

                    <h2>3. Healthcare services</h2>

                    <p className="muted">
                      Select one or more services.
                    </p>

                    <div className="grid">

                      {info.pharmacy.services.map(
                        (service) => (

                          <label
                            key={service}
                            className={
                              services.includes(service)
                                ? "service active"
                                : "service"
                            }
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
                              {SERVICE_NAMES[service] ||
                                service}
                            </span>

                          </label>

                        )
                      )}

                    </div>

                  </section>

                  {/* LIVE APPOINTMENT SLOTS */}

                  <section className="panel">

                    <h2>4. Preferred appointment</h2>

                    <AppointmentFields
                      key={slotRefresh}
                      pharmacyId={pharmacyId}
                      date={appointmentDate}
                      time={appointmentTime}
                      onDateChange={(value) => {
                        setAppointmentDate(value);
                        setAppointmentTime("");
                      }}
                      onTimeChange={setAppointmentTime}
                    />

                  </section>

                  {/* CONFIRMATION */}

                  <section className="panel">

                    <h2>
                      5. Confirm appointment request
                    </h2>

                    <label className="check">

                      <input
                        type="checkbox"
                        required
                        checked={privacyAccepted}
                        onChange={(e) =>
                          setPrivacyAccepted(
                            e.target.checked
                          )
                        }
                      />

                      <span>

                        I have read the{" "}

                        <a
                          href={
                            info.privacy_notice_url ||
                            "/privacy"
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          patient privacy notice
                        </a>

                        {" "}and confirm that I am
                        the patient or authorised
                        to book on the patient's
                        behalf.

                      </span>

                    </label>

                    {error && (

                      <div
                        className="error"
                        role="alert"
                      >
                        {error}
                      </div>

                    )}

                    <button
                      className="primary"
                      type="submit"
                      disabled={
                        saving ||
                        !appointmentTime ||
                        !privacyAccepted ||
                        !dobConfirmed ||
                        services.length === 0
                      }
                    >

                      {saving
                        ? "Submitting appointment..."
                        : "Submit Appointment Request"}

                    </button>

                    <p className="muted">

                      Your appointment is subject
                      to confirmation by the pharmacy.

                    </p>

                  </section>

                </fieldset>

              </form>

            )}

            {/* UNCERTAIN BOOKING RESPONSE */}

            {uncertain && (

              <section className="panel">

                <h2>
                  Booking confirmation outstanding
                </h2>

                <p>{error}</p>

                <p>
                  Keep this private code before
                  leaving the page:
                </p>

                <code className="private-code">
                  {privateCode}
                </code>

                <button
                  type="button"
                  className="primary"
                  disabled={saving}
                  onClick={() => {

                    if (pendingPayload.current) {

                      void sendBooking(
                        pendingPayload.current
                      );

                    }

                  }}
                >
                  Retry the same request
                </button>

              </section>

            )}

            {/* SUCCESSFUL BOOKING */}

            {booking && (

              <section className="panel">

                <div className="success">

                  <h2>
                    Appointment request received
                  </h2>

                  <p>
                    <strong>Pharmacy:</strong>{" "}
                    {info.pharmacy.name}
                  </p>

                  <p>

                    <strong>
                      Requested appointment:
                    </strong>

                    <br />

                    {formatAppointment(
                      booking.requested_at
                    )}

                  </p>

                  <p>

                    <strong>Status:</strong>{" "}

                    {booking.status}

                  </p>

                  {booking.status === "pending" && (

                    <p>
                      Awaiting pharmacy acceptance.
                    </p>

                  )}

                </div>

                <h3>Your private booking code</h3>

                <code className="private-code">
                  {privateCode}
                </code>

                <p className="muted">

                  Keep this code confidential.
                  Use it to check your
                  appointment status.

                </p>

                <button
                  type="button"
                  className="primary"
                  onClick={async () => {

                    try {

                      await navigator.clipboard
                        .writeText(privateCode);

                    } catch {

                      window.alert(
                        "Please copy the code manually."
                      );

                    }

                  }}
                >
                  Copy Private Booking Code
                </button>

              </section>

            )}

            {/* TRACK EXISTING APPOINTMENT */}

            <section className="panel">

              <h2>Check an existing appointment</h2>

              <p className="muted">

                Enter the private booking code
                received when submitting your
                appointment request.

              </p>

              <form onSubmit={checkBooking}>

                <label>

                  Private booking code

                  <input
                    required
                    value={trackingCode}
                    maxLength={64}
                    autoComplete="off"
                    onChange={(e) =>
                      setTrackingCode(e.target.value)
                    }
                  />

                </label>

                <button
                  type="submit"
                  className="primary"
                  disabled={trackingBusy}
                >

                  {trackingBusy
                    ? "Checking appointment..."
                    : "Check Appointment Status"}

                </button>

              </form>

              {trackingError && (

                <div className="error">
                  {trackingError}
                </div>

              )}

              {trackedBooking && (

                <div className="notice">

                  <h3>Appointment status</h3>

                  <p>

                    <strong>Status:</strong>{" "}

                    {trackedBooking.status}

                  </p>

                  <p>

                    <strong>
                      Requested appointment:
                    </strong>

                    <br />

                    {formatAppointment(
                      trackedBooking.requested_at
                    )}

                  </p>

                  {trackedBooking.decline_reason && (

                    <p>

                      <strong>Pharmacy response:</strong>

                      {" "}

                      {trackedBooking.decline_reason}

                    </p>

                  )}

                  {trackedBooking.suggested_appointment_at && (

                    <p>

                      <strong>
                        Alternative appointment:
                      </strong>

                      <br />

                      {formatAppointment(
                        trackedBooking.suggested_appointment_at
                      )}

                    </p>

                  )}

                </div>

              )}

            </section>

          </>

        )}

        {!info && error && (

          <div className="error" role="alert">
            {error}
          </div>

        )}

        <footer>

          PharmacyAppointments · South Africa

          <br />

          <Link href="/privacy">
            Patient Privacy Notice
          </Link>

        </footer>

      </div>

      {/* PAGE STYLING */}

      <style jsx>{`

        .booking-page {
          background: #f4f8f7;
          min-height: 100vh;
          padding: 28px 16px;
          color: #263838;
          font-family: Arial, Helvetica, sans-serif;
        }

        .container {
          max-width: 960px;
          margin: 0 auto;
        }

        .back-link {
          color: #075e59;
          font-weight: 600;
          text-decoration: none;
        }

        .hero {
          background: linear-gradient(
            135deg,
            #075e59,
            #087f8c
          );
          color: white;
          border-radius: 16px;
          padding: 30px;
          margin: 20px 0;
        }

        .hero h1 {
          margin: 0;
          font-size: clamp(25px, 4vw, 36px);
        }

        .hero p {
          color: #d1f1ed;
          margin-bottom: 0;
        }

        .panel {
          background: white;
          border: 1px solid #dce8e6;
          border-radius: 14px;
          padding: 26px;
          margin: 20px 0;
        }

        h2 {
          margin: 0 0 20px;
          font-size: 22px;
        }

        h3 {
          font-size: 18px;
        }

        .grid {
          display: grid;
          grid-template-columns:
            repeat(2, minmax(0, 1fr));
          gap: 18px;
        }

        label {
          display: block;
          font-size: 14px;
          font-weight: 600;
          margin-bottom: 18px;
        }

        input:not([type="checkbox"]),
        select {
          display: block;
          width: 100%;
          min-height: 46px;
          padding: 12px;
          margin-top: 8px;
          border: 1px solid #ccd9d5;
          border-radius: 8px;
          background: white;
          box-sizing: border-box;
          font-size: 15px;
          color: #263838;
        }

        fieldset {
          border: none;
          padding: 0;
          margin: 0;
          min-width: 0;
        }

        .check {
          display: flex;
          align-items: flex-start;
          gap: 12px;
          font-weight: 400;
          line-height: 1.7;
          margin-top: 20px;
        }

        input[type="checkbox"] {
          width: 19px;
          height: 19px;
          accent-color: #087f75;
          flex-shrink: 0;
        }

        .service {
          display: flex;
          gap: 10px;
          align-items: center;
          padding: 15px;
          border: 1px solid #d5e4df;
          border-radius: 10px;
          cursor: pointer;
          margin: 0;
        }

        .service.active {
          background: #edf8f5;
          border-color: #087f75;
          color: #075e59;
        }

        .primary {
          display: block;
          width: 100%;
          background: #075e59;
          color: white;
          border: none;
          border-radius: 8px;
          padding: 15px;
          font-size: 16px;
          font-weight: 700;
          cursor: pointer;
          margin-top: 18px;
        }

        .primary:disabled {
          background: #a4b9b4;
          cursor: not-allowed;
        }

        .notice {
          background: #edf8f5;
          border-left: 4px solid #075e59;
          border-radius: 8px;
          padding: 18px;
          margin: 18px 0;
          line-height: 1.7;
        }

        .success {
          background: #dcfce7;
          color: #166534;
          border-radius: 10px;
          padding: 20px;
          line-height: 1.7;
        }

        .error {
          background: #fef2f2;
          color: #b91c1c;
          border: 1px solid #fecaca;
          border-radius: 8px;
          padding: 16px;
          margin: 18px 0;
          line-height: 1.7;
        }

        .private-code {
          display: block;
          background: #edf8f5;
          border: 1px dashed #087f75;
          padding: 16px;
          border-radius: 8px;
          overflow-wrap: anywhere;
          user-select: all;
        }

        .muted {
          color: #647878;
          line-height: 1.7;
          font-size: 14px;
        }

        a {
          color: #087f75;
        }

        footer {
          text-align: center;
          padding: 30px;
          font-size: 13px;
          color: #647878;
          line-height: 2;
        }

        @media (max-width: 640px) {

          .grid {
            grid-template-columns: 1fr;
          }

          .panel {
            padding: 20px;
          }

          .hero {
            padding: 24px;
          }

        }

      `}</style>

    </main>

  );
}
