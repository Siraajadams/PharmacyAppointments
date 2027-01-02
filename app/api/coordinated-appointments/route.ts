
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const SERVICES = [
  "family_planning",
  "immunisations",
  "hiv_prep_pep",
  "hpv_screening",
];

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function reply(data: object, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

function fail(error: string, status = 400) {
  return reply({ success: false, error }, status);
}

function noticeURL(): string | null {
  if (
    process.env.PA_BOOKING_MODE?.trim() !== "live" ||
    process.env.PA_COORDINATION_MODE?.trim() !== "live" ||
    process.env.VERCEL_ENV !== "production" ||
    process.env.PA_PRIVACY_NOTICE_APPROVED !== "true"
  ) {
    return null;
  }

  const required = [
    "PA_RESPONSIBLE_PARTY_NAME",
    "PA_RESPONSIBLE_PARTY_ADDRESS",
    "PA_PRIVACY_CONTACT_EMAIL",
    "PA_RETENTION_POLICY",
    "PA_DATA_TRANSFER_NOTICE",
    "PA_PRIVACY_NOTICE_URL",
  ];

  if (required.some(k => !process.env[k]?.trim())) {
    return null;
  }

  try {
    const u = new URL(
      process.env.PA_PRIVACY_NOTICE_URL!.trim()
    );

    return u.protocol === "https:" &&
      !u.username &&
      !u.password
      ? u.toString()
      : null;
  } catch {
    return null;
  }
}

function db() {
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();

  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !key) {
    throw new Error(
      "Database configuration unavailable."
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

type DB = ReturnType<typeof db>;

async function facility(client: DB, id: string) {
  const [p, settings] = await Promise.all([
    client
      .from("pa_pharmacies")
      .select(
        "id,name,address,suburb,city,province,postal_code,services"
      )
      .eq("id", id)
      .maybeSingle(),

    client
      .from("pa_booking_settings")
      .select("coordination_enabled")
      .eq("pharmacy_id", id)
      .maybeSingle(),
  ]);

  if (p.error || settings.error) {
    throw new Error("Facility lookup failed.");
  }

  if (
    !p.data ||
    settings.data?.coordination_enabled !== true
  ) {
    return null;
  }

  return {
    ...p.data,
    services: Array.isArray(p.data.services)
      ? p.data.services.filter(
          (s: string) => SERVICES.includes(s)
        )
      : [],
  };
}

function field(
  body: Record<string, unknown>,
  name: string,
  max: number
) {
  const value = body[name];

  return typeof value === "string" &&
    value.trim().length <= max
    ? value.trim()
    : "";
}

function normalizePhone(value: string) {
  if (!/^[+0-9 ()-]+$/.test(value)) {
    return null;
  }

  const phone = value.replace(/[ ()-]/g, "");

  if (/^0[1-9][0-9]{8}$/.test(phone)) {
    return "+27" + phone.slice(1);
  }

  return /^\+[1-9][0-9]{6,14}$/.test(phone)
    ? phone
    : null;
}

function preferredTime(date: string, time: string) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(time)
  ) {
    return null;
  }

  const day = new Date(date + "T00:00:00Z");

  if (
    !Number.isFinite(day.getTime()) ||
    day.toISOString().slice(0, 10) !== date
  ) {
    return null;
  }

  const timestamp = new Date(
    date + "T" + time + ":00+02:00"
  );

  const delta = timestamp.getTime() - Date.now();

  return delta > 0 && delta <= 90 * 86400000
    ? timestamp.toISOString()
    : null;
}

export async function GET(request: NextRequest) {
  try {
    const notice = noticeURL();

    if (!notice) {
      return fail(
        "Appointment coordination is currently unavailable.",
        503
      );
    }

    const id = request.nextUrl.searchParams
      .get("pharmacy_id")
      ?.trim();

    if (!id || id.length > 100) {
      return fail("Select a pharmacy.");
    }

    const p = await facility(db(), id);

    if (!p) {
      return fail(
        "Appointment coordination is unavailable for this facility.",
        404
      );
    }

    return reply({
      success: true,
      pharmacy: p,
      privacy_notice_url: notice,
    });
  } catch {
    return fail(
      "Unable to load the appointment request form.",
      503
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const notice = noticeURL();

    if (!notice) {
      return fail(
        "Appointment coordination is currently unavailable.",
        503
      );
    }

    const raw = await request.text();

    if (raw.length > 8192) {
      return fail("Request too large.", 413);
    }

    let body: Record<string, unknown>;

    try {
      const parsed = JSON.parse(raw);

      if (
        !parsed ||
        typeof parsed !== "object" ||
        Array.isArray(parsed)
      ) {
        return fail("Invalid request.");
      }

      body = parsed;
    } catch {
      return fail("Invalid request.");
    }

    const pharmacyId = field(body, "pharmacy_id", 100);
    const requestKey = field(body, "request_key", 36);
    const name = field(body, "patient_name", 100);

    const phone = normalizePhone(
      field(body, "contact_phone", 30)
    );

    const service = field(body, "service", 40);

    const requestedAt = preferredTime(
      field(body, "date", 10),
      field(body, "time", 5)
    );

    if (
      !pharmacyId ||
      !UUID.test(requestKey) ||
      name.length < 2 ||
      !phone ||
      !requestedAt ||
      body.privacy_acknowledged !== true
    ) {
      return fail(
        "Please enter a valid name, phone, future appointment time and acknowledge the privacy notice."
      );
    }

    const client = db();

    const p = await facility(client, pharmacyId);

    if (!p) {
      return fail(
        "Appointment coordination is unavailable for this facility.",
        404
      );
    }

    if (
      service !== "general" &&
      !p.services.includes(service)
    ) {
      return fail(
        "Select a listed service or a general appointment request."
      );
    }

    // Prevent duplicate requests when the patient retries.

    const prior = await client
      .from("pa_coordinated_appointment_requests")
      .select("id,status")
      .eq("request_key", requestKey)
      .eq("pharmacy_id", pharmacyId)
      .eq("contact_phone", phone)
      .eq("patient_name", name)
      .eq("requested_at", requestedAt)
      .eq("service", service)
      .maybeSingle();

    if (prior.error) {
      return fail(
        "Unable to check your request. Please try again.",
        503
      );
    }

    if (prior.data) {
      return reply({
        success: true,
        reference: prior.data.id,
        status: prior.data.status,
      });
    }

    // Basic repeated-request protection.

    const cutoff = new Date(
      Date.now() - 3600000
    ).toISOString();

    const recent = await client
      .from("pa_coordinated_appointment_requests")
      .select("id", {
        count: "exact",
        head: true,
      })
      .eq("contact_phone", phone)
      .gte("created_at", cutoff);

    if (recent.error) {
      return fail(
        "Unable to submit the request. Please try again.",
        503
      );
    }

    if ((recent.count ?? 0) >= 5) {
      return fail(
        "Too many requests for this contact number. Please try again later.",
        429
      );
    }

    const { data, error } = await client
      .from("pa_coordinated_appointment_requests")
      .insert({
        request_key: requestKey,
        pharmacy_id: pharmacyId,
        patient_name: name,
        contact_phone: phone,
        service,
        requested_at: requestedAt,
        privacy_acknowledged_at:
          new Date().toISOString(),
        status: "pending",
      })
      .select("id,status")
      .single();

    if (error || !data) {
      if (error?.code === "23505") {
        return fail(
          "This request may already have been received. Retry with the same details to recover its reference.",
          409
        );
      }

      return fail(
        "Unable to submit the request. Please try again.",
        503
      );
    }

    // No automatic email is sent to the pharmacy.
    // The authorised coordination team reviews the queue.

    return reply({
      success: true,
      reference: data.id,
      status: data.status,
    }, 201);

  } catch {
    return fail(
      "Unable to submit the request. Please try again.",
      503
    );
  }
}
