
"use client";

import { useEffect, useState } from "react";

// ============================================
// SOUTH AFRICAN LOCAL DATE
// ============================================

function todaySA() {
  return new Date(
    Date.now() + 2 * 60 * 60 * 1000
  ).toISOString().slice(0, 10);
}

// ============================================
// CALCULATE PATIENT AGE
// ============================================

export function calculateAge(dob: string): number | null {

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) {
    return null;
  }

  const parsed = new Date(dob + "T00:00:00Z");

  if (
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== dob ||
    dob > todaySA()
  ) {
    return null;
  }

  const [birthYear, birthMonth, birthDay] =
    dob.split("-").map(Number);

  const [year, month, day] =
    todaySA().split("-").map(Number);

  let age = year - birthYear;

  if (
    month < birthMonth ||
    (month === birthMonth && day < birthDay)
  ) {
    age--;
  }

  return age >= 0 ? age : null;
}

// ============================================
// READ-ONLY PATIENT AGE FIELD
// ============================================

export function PatientAge({
  dateOfBirth,
}: {
  dateOfBirth: string;
}) {

  const age = calculateAge(dateOfBirth);

  return (
    <div style={{ marginTop: "14px" }}>

      <label
        htmlFor="patient-age"
        style={{
          display: "block",
          fontWeight: 600,
          marginBottom: "8px",
        }}
      >
        Age (automatically calculated)
      </label>

      <input
        id="patient-age"
        type="text"
        readOnly
        value={
          age === null
            ? ""
            : `${age} years`
        }
        placeholder="Calculated from date of birth"
        style={{
          width: "100%",
          padding: "13px",
          border: "1px solid #d5e2df",
          borderRadius: "8px",
          background: "#edf8f5",
          color: "#075e59",
          fontWeight: 600,
          boxSizing: "border-box",
        }}
      />

    </div>
  );
}

// ============================================
// APPOINTMENT SELECTOR
// ============================================

type AppointmentProps = {
  pharmacyId: string;
  date: string;
  time: string;
  onDateChange: (value: string) => void;
  onTimeChange: (value: string) => void;
};

type SlotResult = {
  key: string;
  slots: string[];
  error: string;
};

export function AppointmentFields({
  pharmacyId,
  date,
  time,
  onDateChange,
  onTimeChange,
}: AppointmentProps) {

  const [result, setResult] =
    useState<SlotResult | null>(null);

  const key = `${pharmacyId}:${date}`;

  const currentResult =
    result?.key === key ? result : null;

  const slots = currentResult?.slots || [];

  const error = currentResult?.error || "";

  const loading =
    Boolean(date && pharmacyId && !currentResult);

  // ==========================================
  // FETCH AND REFRESH LIVE AVAILABILITY
  // ==========================================

  useEffect(() => {

    if (!date || !pharmacyId) {
      return;
    }

    let active = true;

    let controller: AbortController | null = null;

    async function loadSlots() {

      controller?.abort();

      const currentController =
        new AbortController();

      controller = currentController;

      try {

        const query = new URLSearchParams({
          pharmacy_id: pharmacyId,
          date,
        });

        const response = await fetch(
          `/api/bookings?${query.toString()}`,
          {
            cache: "no-store",
            signal: currentController.signal,
          }
        );

        const data = await response.json();

        if (!response.ok || !data.success) {
          throw new Error(
            "Unable to load appointment availability."
          );
        }

        if (
          active &&
          !currentController.signal.aborted
        ) {

          setResult({
            key,
            slots: Array.isArray(data.available_slots)
              ? data.available_slots
              : [],
            error: "",
          });

        }

      } catch {

        if (
          active &&
          !currentController.signal.aborted
        ) {

          setResult({
            key,
            slots: [],
            error:
              "Unable to load availability. Please try another date or refresh.",
          });

        }

      }
    }

    void loadSlots();

    // Automatically refresh availability

    const refresh = window.setInterval(
      () => void loadSlots(),
      15000
    );

    const refreshOnFocus =
      () => void loadSlots();

    window.addEventListener(
      "focus",
      refreshOnFocus
    );

    return () => {

      active = false;

      controller?.abort();

      window.clearInterval(refresh);

      window.removeEventListener(
        "focus",
        refreshOnFocus
      );

    };

  }, [pharmacyId, date, key]);

  // ==========================================
  // CLEAR A SLOT IF IT IS NO LONGER AVAILABLE
  // ==========================================

  useEffect(() => {

    if (
      time &&
      currentResult &&
      !currentResult.slots.includes(time)
    ) {
      onTimeChange("");
    }

  }, [time, currentResult, onTimeChange]);

  const sunday = date
    ? new Date(
        date + "T12:00:00Z"
      ).getUTCDay() === 0
    : false;

  return (

    <div>

      <label
        htmlFor="appointment-date"
        style={{
          display: "block",
          marginBottom: "8px",
          fontWeight: 600,
        }}
      >
        Appointment date *
      </label>

      <input
        id="appointment-date"
        name="appointment_date"
        type="date"
        required
        min={todaySA()}
        value={date}
        onChange={(event) => {

          onTimeChange("");

          onDateChange(event.target.value);

        }}
        style={{
          width: "100%",
          padding: "14px",
          border: "1px solid #d5e2df",
          borderRadius: "8px",
          boxSizing: "border-box",
        }}
      />

      <div
        style={{
          background: "#edf8f5",
          borderRadius: "10px",
          padding: "16px",
          marginTop: "16px",
          lineHeight: 1.8,
          color: "#075e59",
          fontSize: "14px",
        }}
      >

        <strong>Clinic operating hours</strong>

        <div>
          Monday – Friday: 10:00 – 17:00
        </div>

        <div>
          Saturday: 09:00 – 13:00
        </div>

        <div>
          Sunday: Closed
        </div>

      </div>

      <div
        style={{
          marginTop: "24px",
          marginBottom: "12px",
          fontWeight: 700,
        }}
      >
        Select an available appointment time *
      </div>

      {!date && (
        <p>Please select an appointment date.</p>
      )}

      {loading && (
        <p>Loading available appointments...</p>
      )}

      {error && (
        <p role="alert" style={{ color: "#b91c1c" }}>
          {error}
        </p>
      )}

      {date &&
        !loading &&
        !error &&
        slots.length === 0 && (

        <div
          style={{
            background: "#fff7ed",
            padding: "16px",
            borderRadius: "8px",
            color: "#9a3412",
          }}
        >

          {sunday
            ? "The pharmacy is closed on Sundays."
            : "No appointments are available on this date. Please select another date."}

        </div>

      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns:
            "repeat(auto-fit, minmax(90px, 1fr))",
          gap: "10px",
        }}
      >

        {slots.map((slot) => (

          <button
            key={slot}
            type="button"
            aria-pressed={time === slot}
            onClick={() => onTimeChange(slot)}
            style={{
              border: "1px solid #0d9488",
              borderRadius: "8px",
              padding: "14px 8px",
              cursor: "pointer",
              fontWeight: 700,
              fontSize: "15px",
              background:
                time === slot
                  ? "#075e59"
                  : "#edf8f5",
              color:
                time === slot
                  ? "#ffffff"
                  : "#075e59",
            }}
          >

            {slot}

          </button>

        ))}

      </div>

      <input
        type="hidden"
        name="appointment_time"
        value={slots.includes(time) ? time : ""}
      />

      {time && slots.includes(time) && (

        <div
          style={{
            background: "#dcfce7",
            padding: "16px",
            borderRadius: "8px",
            color: "#166534",
            marginTop: "18px",
          }}
        >

          <strong>Selected appointment</strong>

          <div>
            {date} at {time}
          </div>

          <div>Duration: 30 minutes</div>

        </div>

      )}

      <p
        style={{
          color: "#647878",
          fontSize: "13px",
          lineHeight: 1.7,
          marginTop: "16px",
        }}
      >

        Appointments must be booked at least
        30 minutes in advance. All times are
        South African local time. Booked slots
        are automatically removed from availability.

      </p>

      <p
        style={{
          color: "#647878",
          fontSize: "12px",
        }}
      >
        Availability refreshes every 15 seconds.
      </p>

    </div>

  );

}
