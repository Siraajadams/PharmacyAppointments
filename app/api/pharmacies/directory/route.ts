
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const RADII = [5, 10, 25, 50];
const PAGE_SIZE = 24;
const EARTH_RADIUS_KM = 6371;

const VALID_SERVICES = [
  "all",
  "family_planning",
  "immunisations",
  "hiv_prep_pep",
  "hpv_screening",
];

type Pharmacy = {
  id: string;
  name: string;
  address: string;
  suburb?: string;
  city?: string;
  province?: string;
  postal_code?: string;
  phone?: string | null;
  latitude: number | null;
  longitude: number | null;
  services: string[];
  active: boolean;
  services_verified: boolean;
};

type SearchablePharmacy = Pharmacy & {
  latitude: number;
  longitude: number;
};

type Coordinates = {
  lat: number;
  lng: number;
};

type GoogleAddressComponent = {
  long_name: string;
  short_name: string;
  types: string[];
};

type GoogleResult = {
  formatted_address?: string;
  partial_match?: boolean;
  address_components?: GoogleAddressComponent[];
  geometry?: {
    location: Coordinates;
  };
};

type GoogleResponse = {
  status: string;
  results?: GoogleResult[];
};

// LOAD ALL LIVE PHARMACIES

function getSupabase() {
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();

  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !key) {
    throw new SearchError(
      "Supabase environment variables are missing.",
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
        fetch(input, { ...init, cache: "no-store" }),
    },
  });
}

async function loadPharmacies(): Promise<Pharmacy[]> {
  const supabase = getSupabase();
  const pharmacies: Pharmacy[] = [];
  const pageSize = 500;

  for (let start = 0; ; start += pageSize) {
    const { data, error } = await supabase
      .from("pa_pharmacies")
      .select(
        "id,name,address,suburb,city,province,postal_code,phone,latitude,longitude,services,active,services_verified"
      )
      .order("id")
      .range(start, start + pageSize - 1);

    if (error) {
      console.error(
        "Supabase directory error:",
        error.code,
        error.message
      );

      throw new SearchError(
        "Unable to load the pharmacy database.",
        503
      );
    }

    const rows = (data || []) as Pharmacy[];
    pharmacies.push(...rows);

    if (rows.length < pageSize) break;
  }

  return pharmacies;
}

// ERROR HANDLING

class SearchError extends Error {
  public statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "SearchError";
    this.statusCode = statusCode;
  }
}

function jsonResponse(
  data: Record<string, unknown>,
  status = 200
) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

function errorResponse(
  message: string,
  status: number
) {
  return jsonResponse(
    {
      success: false,
      error: message,
    },
    status
  );
}

// GPS VALIDATION

function validCoordinates(
  latitude: unknown,
  longitude: unknown
): boolean {
  return (
    typeof latitude === "number" &&
    typeof longitude === "number" &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180 &&
    !(latitude === 0 && longitude === 0)
  );
}

// ONLINE BOOKING ELIGIBILITY
// This does not restrict directory searches.

function isBookingEligible(
  pharmacy: Pharmacy
): pharmacy is SearchablePharmacy {
  return (
    pharmacy.active === true &&
    pharmacy.services_verified === true &&
    typeof pharmacy.name === "string" &&
    pharmacy.name.trim().length > 0 &&
    typeof pharmacy.address === "string" &&
    pharmacy.address.trim().length > 0 &&
    typeof pharmacy.latitude === "number" &&
    typeof pharmacy.longitude === "number" &&
    validCoordinates(
      pharmacy.latitude,
      pharmacy.longitude
    ) &&
    Array.isArray(pharmacy.services) &&
    pharmacy.services.some(
      (service) =>
        service !== "all" &&
        VALID_SERVICES.includes(service)
    )
  );
}

// CALCULATE DISTANCE BETWEEN GPS POSITIONS

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function calculateDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const deltaLat = toRadians(lat2 - lat1);
  const deltaLon = toRadians(lon2 - lon1);

  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(deltaLon / 2) ** 2;

  const c =
    2 *
    Math.asin(
      Math.sqrt(Math.max(0, Math.min(1, a)))
    );

  return EARTH_RADIUS_KM * c;
}

// POSTAL CODE GEOLOCATION

async function geocodePostalCode(
  postal: string
): Promise<Coordinates> {
  const apiKey =
    process.env.GOOGLE_MAPS_API_KEY?.trim();

  if (!apiKey) {
    throw new SearchError(
      "Google Maps has not been configured.",
      503
    );
  }

  const url = new URL(
    "https://maps.googleapis.com/maps/api/geocode/json"
  );

  url.searchParams.set(
    "components",
    `postal_code:${postal}|country:ZA`
  );

  url.searchParams.set("region", "za");
  url.searchParams.set("language", "en");
  url.searchParams.set("key", apiKey);

  let data: GoogleResponse;

  try {
    const response = await fetch(url.toString(), {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      throw new SearchError(
        "Unable to connect to Google Maps.",
        502
      );
    }

    data = await response.json();
  } catch (error: unknown) {
    if (error instanceof SearchError) {
      throw error;
    }

    throw new SearchError(
      "The location service is temporarily unavailable.",
      503
    );
  }

  if (data.status === "ZERO_RESULTS") {
    throw new SearchError(
      "Postal code not found. Please enter a valid South African street postal code.",
      404
    );
  }

  if (
    data.status === "OVER_QUERY_LIMIT" ||
    data.status === "OVER_DAILY_LIMIT"
  ) {
    throw new SearchError(
      "The location service has temporarily reached its usage limit.",
      503
    );
  }

  if (data.status === "REQUEST_DENIED") {
    console.error(
      "Google Geocoding API: REQUEST_DENIED"
    );

    throw new SearchError(
      "The location service is currently unavailable.",
      503
    );
  }

  if (data.status !== "OK") {
    console.error(
      "Google Geocoding API status:",
      data.status
    );

    throw new SearchError(
      "Unable to locate the postal code.",
      502
    );
  }

  const results = Array.isArray(data.results)
    ? data.results
    : [];

  const matches: Coordinates[] = [];

  for (const result of results) {
    const components =
      result.address_components || [];

    const country = components.find(
      (component) =>
        component.types.includes("country")
    );

    const postcode = components.find(
      (component) =>
        component.types.includes("postal_code")
    );

    const location =
      result.geometry?.location;

    if (
      !result.partial_match &&
      country?.short_name === "ZA" &&
      postcode?.long_name === postal &&
      location &&
      validCoordinates(
        location.lat,
        location.lng
      )
    ) {
      matches.push(location);
    }
  }

  if (matches.length === 0) {
    throw new SearchError(
      "We could not confirm this South African street postal code.",
      404
    );
  }

  const firstLocation = matches[0];

  const ambiguous = matches.some(
    (location) =>
      calculateDistance(
        firstLocation.lat,
        firstLocation.lng,
        location.lat,
        location.lng
      ) > 1
  );

  if (ambiguous) {
    throw new SearchError(
      "This postal code matches multiple locations. Please try another nearby street postal code.",
      422
    );
  }

  return firstLocation;
}

// ONLINE BOOKING STATUS

type BookingState =
  | "available"
  | "unavailable"
  | "unknown";

function privacyReady(): boolean {
  const required = [
    "PA_RESPONSIBLE_PARTY_NAME",
    "PA_RESPONSIBLE_PARTY_ADDRESS",
    "PA_PRIVACY_CONTACT_EMAIL",
    "PA_RETENTION_POLICY",
    "PA_DATA_TRANSFER_NOTICE",
    "PA_PRIVACY_NOTICE_URL",
  ];

  if (
    process.env.PA_PRIVACY_NOTICE_APPROVED !== "true" ||
    required.some(k => !process.env[k]?.trim())
  ) {
    return false;
  }

  try {
    const u = new URL(
      process.env.PA_PRIVACY_NOTICE_URL!.trim()
    );

    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password
    );
  } catch {
    return false;
  }
}

async function bookingStates(
  ids: string[]
): Promise<Map<string, BookingState>> {
  const states = new Map<string, BookingState>();

  ids.forEach(id => states.set(id, "unavailable"));

  if (
    process.env.PA_BOOKING_MODE?.trim() !== "live" ||
    process.env.VERCEL_ENV !== "production" ||
    !privacyReady()
  ) {
    return states;
  }

  const approved = new Set(
    (process.env.PA_PRODUCTION_LIVE_PHARMACIES || "")
      .split(",")
      .map(id => id.trim())
      .filter(Boolean)
  );

  const eligible = ids.filter(id => approved.has(id));

  if (!eligible.length) return states;

  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();

  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !key) return states;

  const db = createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: (input, init) =>
        fetch(input, { ...init, cache: "no-store" }),
    },
  });

  for (let i = 0; i < eligible.length; i += 100) {
    const batch = eligible.slice(i, i + 100);

    const { data, error } = await db
      .from("pa_booking_settings")
      .select("pharmacy_id,booking_enabled,email_verified")
      .in("pharmacy_id", batch);

    if (error) {
      batch.forEach(
        id => states.set(id, "unknown")
      );

      continue;
    }

    for (const row of data || []) {
      if (
        row.booking_enabled === true &&
        row.email_verified === true
      ) {
        states.set(
          String(row.pharmacy_id),
          "available"
        );
      }
    }
  }

  return states;
}

const normalize = (s: unknown) =>
  String(s ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

// PHARMACY DIRECTORY SEARCH

export async function POST(request: NextRequest) {
  try {
    let input: Record<string, unknown>;

    try {
      const raw = await request.text();

      if (raw.length > 8192) {
        return errorResponse(
          "Search request too large.",
          413
        );
      }

      const body = JSON.parse(raw);

      if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body)
      ) {
        return errorResponse(
          "Invalid search request.",
          400
        );
      }

      input = body;
    } catch {
      return errorResponse(
        "Invalid search request.",
        400
      );
    }

    if (
      input.q !== undefined &&
      typeof input.q !== "string"
    ) {
      return errorResponse(
        "Invalid search text.",
        400
      );
    }

    const q =
      typeof input.q === "string"
        ? input.q.trim()
        : "";

    const service =
      typeof input.service === "string"
        ? input.service
        : "all";

    const radius =
      input.radius_km === undefined
        ? 10
        : input.radius_km;

    const page =
      input.page === undefined
        ? 1
        : input.page;

    const onlineOnly = input.online_only === true;

    if (
      q.length > 120 ||
      (q && !normalize(q)) ||
      !VALID_SERVICES.includes(service) ||
      typeof radius !== "number" ||
      !RADII.includes(radius) ||
      typeof page !== "number" ||
      !Number.isInteger(page) ||
      page < 1 ||
      page > 10000
    ) {
      return errorResponse(
        "Check your search filters.",
        400
      );
    }

    const hasCoordinates =
      input.latitude !== undefined ||
      input.longitude !== undefined;

    if (
      hasCoordinates &&
      !validCoordinates(
        input.latitude,
        input.longitude
      )
    ) {
      return errorResponse(
        "Invalid location coordinates.",
        400
      );
    }

    if (hasCoordinates && q) {
      return errorResponse(
        "Choose location or text search.",
        400
      );
    }

    const postal = /^\d{4}$/.test(q);

    let location: Coordinates | null =
      hasCoordinates
        ? {
            lat: input.latitude as number,
            lng: input.longitude as number,
          }
        : null;

    let warning: string | null = null;
    let attribution: string | null = null;

    if (postal) {
      try {
        location = await geocodePostalCode(q);
        attribution = "Google Maps";
      } catch {
        warning =
          "Distance lookup unavailable. Showing exact postal-code matches only.";
      }
    }

    // ALL SUPABASE FACILITIES ARE SEARCHABLE.

    const source = (await loadPharmacies()).filter(
      p =>
        typeof p.name === "string" &&
        p.name.trim().length > 0
    );

    const words = normalize(q)
      .split(" ")
      .filter(Boolean);

    const matches = source
      .filter(
        p =>
          service === "all" ||
          (
            Array.isArray(p.services) &&
            p.services.includes(service)
          )
      )
      .filter(p => {
        if (location || !q) return true;

        if (postal) {
          return (
            String(p.postal_code ?? "").trim() === q
          );
        }

        const haystack = normalize(
          [
            p.name,
            p.address,
            p.suburb,
            p.city,
            p.province,
            p.postal_code,
          ].join(" ")
        );

        return words.every(
          word => haystack.includes(word)
        );
      })
      .map(p => {
        const hasGPS = validCoordinates(
          p.latitude,
          p.longitude
        );

        const phone =
          typeof p.phone === "string"
            ? p.phone.trim()
            : "";

        const digits = phone.replace(/[^0-9]/g, "");

        const landline =
          /^(?:0[1-5][0-9]{8}|27[1-5][0-9]{8})$/.test(
            digits
          );

        const publicPhone =
          phone &&
          (p.services_verified === true || landline)
            ? phone
            : null;

        return {
          id: p.id,
          name: p.name,
          address: p.address || "",
          suburb: p.suburb || "",
          city: p.city || "",
          province: p.province || "",
          postal_code: p.postal_code || "",
          phone: publicPhone,

          latitude: hasGPS ? p.latitude : null,
          longitude: hasGPS ? p.longitude : null,

          services: Array.isArray(p.services)
            ? p.services.filter(
                s =>
                  s !== "all" &&
                  VALID_SERVICES.includes(s)
              )
            : [],

          services_verified:
            p.services_verified === true,

          active: p.active === true,

          booking_eligible: isBookingEligible(p),

          distance_km:
            location && hasGPS
              ? calculateDistance(
                  location.lat,
                  location.lng,
                  p.latitude!,
                  p.longitude!
                )
              : null,

          rank:
            q && normalize(p.name) === normalize(q)
              ? 0
              : q &&
                normalize(p.name).startsWith(
                  normalize(q)
                )
              ? 1
              : 2,
        };
      })
      .filter(
        p =>
          !location ||
          (
            p.distance_km !== null &&
            p.distance_km <= radius
          )
      )
      .sort(
        (a, b) =>
          (
            a.distance_km !== null &&
            b.distance_km !== null
              ? a.distance_km - b.distance_km
              : a.rank - b.rank
          ) ||
          a.name.localeCompare(b.name) ||
          String(a.id).localeCompare(String(b.id))
      );

    if (location) {
      warning = [
        warning,
        "Distances use the supplied coordinates and are straight-line estimates. Listings without usable coordinates are not included; confirm the address before travelling.",
      ]
        .filter(Boolean)
        .join(" ");
    }

    const checked = onlineOnly
      ? await bookingStates(
          matches
            .filter(p => p.booking_eligible)
            .map(p => p.id)
        )
      : null;

    if (
      checked &&
      [...checked.values()].some(
        state => state === "unknown"
      )
    ) {
      warning = [
        warning,
        "Some booking statuses could not be verified; those pharmacies are excluded by the online-only filter.",
      ]
        .filter(Boolean)
        .join(" ");
    }

    const filtered = checked
      ? matches.filter(
          p => checked.get(p.id) === "available"
        )
      : matches;

    const pageItems = filtered.slice(
      (page - 1) * PAGE_SIZE,
      page * PAGE_SIZE
    );

    const states =
      checked ||
      await bookingStates(
        pageItems
          .filter(p => p.booking_eligible)
          .map(p => p.id)
      );

    const pharmacies = pageItems.map(
      ({ rank, booking_eligible, ...p }) => ({
        ...p,

        distance_km:
          p.distance_km === null
            ? null
            : Number(p.distance_km.toFixed(2)),

        booking_status: booking_eligible
          ? states.get(p.id) || "unknown"
          : "unavailable",
      })
    );

    return jsonResponse({
      success: true,
      pharmacies,
      total: filtered.length,
      page,
      page_size: PAGE_SIZE,
      radius_km: location ? radius : null,
      warning,
      attribution,
    });
  } catch (error) {
    if (error instanceof SearchError) {
      return errorResponse(
        error.message,
        error.statusCode
      );
    }

    console.error(
      "Pharmacy directory search failed."
    );

    return errorResponse(
      "Unable to search pharmacies. Please try again.",
      500
    );
  }
}
