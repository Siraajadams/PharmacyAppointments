
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

// ==========================================
// PHARMACYAPPOINTMENTS SOUTH AFRICA
// API: /api/pharmacies
// VERSION: 2.0.0
// ==========================================

const SEARCH_RADIUS_KM = 7;
const EARTH_RADIUS_KM = 6371;

const VALID_SERVICES = [
  "all",
  "family_planning",
  "immunisations",
  "hiv_prep_pep",
  "hpv_screening",
];

// ==========================================
// TYPES
// ==========================================

type Pharmacy = {
  id: string;
  name: string;
  address: string;
  suburb?: string;
  city?: string;
  province?: string;
  postal_code?: string;
  phone?: string | null;
  email?: string | null;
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

// ==========================================
// LOAD LIVE SUPABASE PHARMACY DIRECTORY
// ==========================================

function getSupabase() {
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();

  const key =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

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
        fetch(input, {
          ...init,
          cache: "no-store",
        }),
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
      .eq("active", true)
      .eq("services_verified", true)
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

// ==========================================
// API ERROR CLASS
// ==========================================

class SearchError extends Error {
  public statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "SearchError";
    this.statusCode = statusCode;
  }
}

// ==========================================
// JSON RESPONSE
// ==========================================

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

// ==========================================
// VALIDATE GPS COORDINATES
// ==========================================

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

// ==========================================
// CHECK PHARMACY READINESS
// ==========================================

function isSearchable(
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

// ==========================================
// HAVERSINE DISTANCE CALCULATION
// ==========================================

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

// ==========================================
// GOOGLE MAPS GEOCODING
// ==========================================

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

  // ==========================================
  // HANDLE GOOGLE MAPS RESPONSE STATUSES
  // ==========================================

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

  // ==========================================
  // ACCEPT CONFIRMED SOUTH AFRICAN POSTAL CODES
  // ==========================================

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

  // ==========================================
  // PREVENT AMBIGUOUS POSTAL CODE SEARCHES
  // ==========================================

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

// ==========================================
// POST: SEARCH PHARMACIES WITHIN 7 KM
// ==========================================

export async function POST(
  request: NextRequest
) {
  try {
    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return errorResponse(
        "Invalid search request.",
        400
      );
    }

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

    const input =
      body as Record<string, unknown>;

    const postal =
      typeof input.postal === "string"
        ? input.postal.trim()
        : "";

    const service =
      typeof input.service === "string"
        ? input.service.trim()
        : "all";

    // ==========================================
    // VALIDATE POSTAL CODE
    // ==========================================

    if (!/^\d{4}$/.test(postal)) {
      return errorResponse(
        "Please enter a valid four-digit South African postal code.",
        400
      );
    }

    // ==========================================
    // VALIDATE HEALTHCARE SERVICE
    // ==========================================

    if (!VALID_SERVICES.includes(service)) {
      return errorResponse(
        "Please select a valid healthcare service.",
        400
      );
    }

    // ==========================================
    // FETCH LIVE SUPABASE PHARMACY DIRECTORY
    // ==========================================

    const pharmacies = await loadPharmacies();

    // ==========================================
    // EXCLUDE INACTIVE AND INCOMPLETE PHARMACIES
    // ==========================================

    const availablePharmacies =
      pharmacies.filter(isSearchable);

    if (availablePharmacies.length === 0) {
      return errorResponse(
        "No verified pharmacies are currently visible in the public directory.",
        503
      );
    }

    // ==========================================
    // FILTER PHARMACIES BY SELECTED SERVICE
    // ==========================================

    const eligiblePharmacies =
      availablePharmacies.filter(
        (pharmacy) =>
          service === "all" ||
          pharmacy.services.includes(service)
      );

    // ==========================================
    // CONVERT POSTAL CODE INTO GPS COORDINATES
    // ==========================================

    const patientLocation =
      await geocodePostalCode(postal);

    // ==========================================
    // CALCULATE DISTANCE FOR EVERY PHARMACY
    // ==========================================

    const nearbyPharmacies = eligiblePharmacies
      .map((pharmacy) => {
        const distance = calculateDistance(
          patientLocation.lat,
          patientLocation.lng,
          pharmacy.latitude,
          pharmacy.longitude
        );

        return {
          id: pharmacy.id,
          name: pharmacy.name,
          address: pharmacy.address,
          suburb: pharmacy.suburb || "",
          city: pharmacy.city || "",
          province: pharmacy.province || "",
          postal_code:
            pharmacy.postal_code || "",
          phone: pharmacy.phone || null,

          services: pharmacy.services.filter(
            (item) =>
              item !== "all" &&
              VALID_SERVICES.includes(item)
          ),

          distance_km: distance,
        };
      })

      // ==========================================
      // EXCLUDE PHARMACIES OUTSIDE 5 KM
      // ==========================================

      .filter(
        (pharmacy) =>
          pharmacy.distance_km <= SEARCH_RADIUS_KM
      )

      // ==========================================
      // SORT NEAREST PHARMACY FIRST
      // ==========================================

      .sort(
        (a, b) =>
          a.distance_km - b.distance_km ||
          a.name.localeCompare(b.name)
      )

      // ==========================================
      // FORMAT DISTANCE FOR PATIENT DISPLAY
      // ==========================================

      .map((pharmacy) => ({
        ...pharmacy,
        distance_km: Number(
          pharmacy.distance_km.toFixed(2)
        ),
      }));

    // ==========================================
    // RETURN SEARCH RESULTS
    // ==========================================

    return jsonResponse({
      success: true,
      postal,
      service,
      radius_km: SEARCH_RADIUS_KM,
      total: nearbyPharmacies.length,
      pharmacies: nearbyPharmacies,
      
attribution: "Google Maps",

diagnostics: {
  postal_code: postal,

  google_postal_coordinates: {
    latitude: patientLocation.lat,
    longitude: patientLocation.lng,
  },

  eligible_pharmacies: eligiblePharmacies.length,

  pharmacy_distances: eligiblePharmacies
    .filter(pharmacy =>
      pharmacy.postal_code?.trim() === postal
    )
    .map(pharmacy => {
      const distance = calculateDistance(
        patientLocation.lat,
        patientLocation.lng,
        pharmacy.latitude,
        pharmacy.longitude
      );

      return {
        id: pharmacy.id,
        name: pharmacy.name,
        postal_code: pharmacy.postal_code,
        latitude: pharmacy.latitude,
        longitude: pharmacy.longitude,
        calculated_distance_km: Number(
          distance.toFixed(3)
        ),
        within_5km: distance <= SEARCH_RADIUS_KM,
      };
    }),
},


      message:
        nearbyPharmacies.length > 0
          ? `${nearbyPharmacies.length} participating pharmacies found within 5 km.`
          : "No participating pharmacies found within 5 km for the selected service.",
    });

  } catch (error: unknown) {
    if (error instanceof SearchError) {
      return errorResponse(
        error.message,
        error.statusCode
      );
    }

    console.error(
      "Unexpected pharmacy search error."
    );

    return errorResponse(
      "Unable to search for pharmacies. Please try again.",
      500
    );
  }
}

// ==========================================
// GET: API HEALTH CHECK
// ==========================================

export async function GET() {
  try {
    const pharmacies = await loadPharmacies();

    const searchablePharmacies =
      pharmacies.filter(isSearchable);

    const missingCoordinates = pharmacies.filter(
      (pharmacy) =>
        !validCoordinates(
          pharmacy.latitude,
          pharmacy.longitude
        )
    );

    // ==========================================
    // HEALTHCARE SERVICE COUNTS
    // ==========================================

    const serviceCounts = {
      family_planning: searchablePharmacies.filter(
        (pharmacy) =>
          pharmacy.services.includes("family_planning")
      ).length,

      immunisations: searchablePharmacies.filter(
        (pharmacy) =>
          pharmacy.services.includes("immunisations")
      ).length,

      hiv_prep_pep: searchablePharmacies.filter(
        (pharmacy) =>
          pharmacy.services.includes("hiv_prep_pep")
      ).length,

      hpv_screening: searchablePharmacies.filter(
        (pharmacy) =>
          pharmacy.services.includes("hpv_screening")
      ).length,
    };

    const mapsConfigured = Boolean(
      process.env.GOOGLE_MAPS_API_KEY?.trim()
    );

    // ==========================================
    // API HEALTH CHECK RESPONSE
    // ==========================================

    return jsonResponse({
      success: true,
      application: "PharmacyAppointments",
      version: "2.0.0",
      status: "online",
      country: "South Africa",

      search: {
        radius_km: SEARCH_RADIUS_KM,
        distance_method: "Haversine",
        ready:
          mapsConfigured &&
          searchablePharmacies.length > 0,
      },

      integrations: {
        google_maps_configured: mapsConfigured,
        google_maps_connectivity_tested: false,
        supabase_required: true,
        supabase_connected: true,
        database: "Supabase Live Directory",
        table: "pa_pharmacies",
      },

      directory: {
        scope: "Active verified public pharmacies",

        active_verified_pharmacies:
          pharmacies.length,

        searchable_pharmacies:
          searchablePharmacies.length,

        incomplete_active_verified_pharmacies:
          pharmacies.length -
          searchablePharmacies.length,

        missing_coordinates:
          missingCoordinates.length,
      },

      services: serviceCounts,
    });

  } catch (error: unknown) {
    if (error instanceof SearchError) {
      return errorResponse(
        error.message,
        error.statusCode
      );
    }

    console.error(
      "Unexpected pharmacy health check error."
    );

    return errorResponse(
      "Unable to load the pharmacy directory.",
      500
    );
  }
}
