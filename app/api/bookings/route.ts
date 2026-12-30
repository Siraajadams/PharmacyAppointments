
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
    console.error(
      "Booking database configuration incomplete."
    );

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
  if (
    process.env.PA_BOOKING_MODE?.trim() !== "live"
  ) {
    return false;
  }

  if (
    process.env.VERCEL_ENV !== "production"
  ) {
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

  const date = new Date(
    value + "T00:00:00Z"
  );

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

  if (
    !validDate(dob) ||
    dob > todaySA()
  ) {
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
    throw new BookingError(
      "Invalid form field."
    );
  }

  const cleaned = value.trim();

  if (cleaned.length > max) {
    throw new BookingError(
      "Form field is too long."
    );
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

  console.error(
    "Appointment API failed."
  );

  return reply(
    {
      success: false,
      error: "Unable to process the appointment.",
    },
    500
  );
}

// ============================================
// GET: LOAD LIVE BOOKING FORM
// ============================================

export async function GET(
  request: NextRequest
) {

  try {

    const pharmacyId =
      request.nextUrl.searchParams
        .get("pharmacy_id")
        ?.trim();

    if (
      !pharmacyId ||
      pharmacyId.length > 100
    ) {
      throw new BookingError(
        "Select a pharmacy."
      );
    }

    const supabase = database();

    // ========================================
    // LOAD VERIFIED PHARMACY AND SCHEME DATA
    // ========================================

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
          .select(
            "booking_enabled,email_verified"
          )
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

    // ========================================
    // LIVE MODE — NO DEMO BOOKINGS
    // ========================================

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
    // LOAD LIVE APPOINTMENT SLOTS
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

        available_slots:
          (slots.data || []).map(
            (row: { slot_time: string }) =>
              row.slot_time
          ),

      });
    }

    // ========================================
    // LIVE BOOKING CONFIGURATION
    // ========================================

    console.info("[BOOKING CONFIG]", {

      pharmacy_id: pharmacyId,

      pilot_enabled: pilot,

      live_enabled: live,

      privacy_notice_ready: Boolean(notice),

      pharmacy_booking_enabled:
        pharmacyBookingEnabled,

      pharmacy_email_verified:
        pharmacyEmailVerified,

      available_services:
        availableServices.length,

      booking_available:
        bookingAvailable,

    });

    return reply({

      success: true,

      pharmacy: {

        ...pharmacy.data,

        services:
          availableServices,

      },

      medical_schemes:
        schemes.data || [],

      privacy_notice_url:
        notice,

      booking_enabled:
        bookingAvailable,

      pilot,

      live,

    });

  } catch (error) {

    return handleError(error);

  }
}

// ============================================
// POST: CREATE OR TRACK LIVE APPOINTMENT
// ============================================

export async function POST(
  request: NextRequest
) {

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

      throw new BookingError(
        "Invalid request."
      );
    }

    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed)
    ) {

      throw new BookingError(
        "Invalid request."
      );
    }

    const body =
      parsed as Record<string, unknown>;

    const action =
      field(body, "action", 30);

    const pharmacyId =
      field(body, "pharmacy_id", 100);

    const token =
      field(body, "tracking_token", 64);

    if (!pharmacyId) {

      throw new BookingError(
        "Select a pharmacy."
      );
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

      throw new BookingError(
        "Invalid booking action."
      );
    }

    // ========================================
    // PRODUCTION LIVE ACTIVATION CONTROL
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

    const firstName =
      field(body, "first_name", 100);

    const surname =
      field(body, "surname", 100);

    const documentType =
      field(body, "document_type", 30);

    const documentNumber =
      field(body, "document_number", 50)
        .toUpperCase();

    const passportCountry =
      field(body, "passport_country", 100);

    const dob =
      field(body, "date_of_birth", 10);

    const mobile =
      field(body, "mobile_number", 30);

    const email =
      field(body, "email", 254);

    if (
      !firstName ||
      !surname
    ) {

      throw new BookingError(
        "First name and surname are required."
      );
    }

    if (
      !validDate(dob) ||
      dob > todaySA()
    ) {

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
      (
        !documentNumber ||
        !passportCountry
      )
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

    const funding =
      field(body, "funding_type", 30);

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
      (
        !scheme ||
        !member
      )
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
    // VERIFY LIVE PHARMACY
    // ========================================

    const [
      currentPharmacy,
      currentSettings,
    ] = await Promise.all([

      supabase
        .from("pa_pharmacies")
        .select("id,services")
        .eq("id", pharmacyId)
        .eq("active", true)
        .eq("services_verified", true)
        .maybeSingle(),

      supabase
        .from("pa_booking_settings")
        .select(
          "booking_enabled,email_verified"
        )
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
      Array.isArray(
        currentPharmacy.data.services
      )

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

    if (
      body.privacy_acknowledged !== true
    ) {

      throw new BookingError(
        "Please acknowledge the patient privacy notice."
      );
    }

    // ========================================
    // SAVE REAL PATIENT APPOINTMENT
    // ========================================

    // Existing database triggers validate
    // appointment availability and queue email.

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

        if (
          retry.data &&
          !retry.error
        ) {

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
    // SUCCESSFUL LIVE BOOKING REQUEST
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
