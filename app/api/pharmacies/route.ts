
import { NextRequest, NextResponse } from "next/server";
import pharmacyDirectory from "../../../data/pharmacies.json";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SEARCH_RADIUS_KM = 5;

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
  latitude: number;
  longitude: number;
  services: string[];
  active: boolean;
};

type Coordinates = {
  lat: number;
  lng: number;
};

type GoogleResult = {
  partial_match?: boolean;
  address_components?: {
    long_name: string;
    short_name: string;
    types: string[];
  }[];
  geometry: {
    location: Coordinates;
  };
};

type GoogleResponse = {
  status: string;
  results: GoogleResult[];
};

const pharmacies = pharmacyDirectory as Pharmacy[];

// ========================================
// DISTANCE CALCULATION - HAVERSINE FORMULA
// ========================================

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function calculateDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const earthRadiusKm = 6371;

  const deltaLat = toRadians(lat2 - lat1);
  const deltaLon = toRadians(lon2 - lon1);

  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(deltaLon / 2) ** 2;

  const c =
    2 * Math.asin(Math.sqrt(Math.min(1, a)));

  return earthRadiusKm * c;
}

// ========================================
// VALIDATE COORDINATES
// ========================================

function validCoordinates(
  lat: number,
  lng: number
): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

// ========================================
// API ERROR HANDLING
// ========================================

class SearchError extends Error {
  constructor(
    message: string,
    public statusCode: number
  ) {
    super(message);
    this.name = "SearchError";
  }
}

function errorResponse(
  message: string,
  status: number
) {
  return NextResponse.json(
    {
      success: false,
      error: message,
    },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}

// ========================================
// GOOGLE MAPS GEOCODING
// ========================================

async function geocodePostalCode(
  postal: string
): Promise<Coordinates> {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;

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

  let response: Response;

  try {
    response = await fetch(url.toString(), {
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new SearchError(
      "The location service is temporarily unavailable.",
      503
    );
  }

  if (!response.ok) {
    throw new SearchError(
      "Unable to connect to the location service.",
      502
    );
  }

  const data: GoogleResponse =
    await response.json();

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
      "The location service is temporarily unavailable.",
      503
    );
  }

  if (data.status !== "OK") {
    console.error(
      "Geocoding status:",
      data.status
    );

    throw new SearchError(
      "Unable to locate the postal code.",
      502
    );
  }

  const matches = data.results.filter((result) => {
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

    const location = result.geometry?.location;

    return (
      !result.partial_match &&
      country?.short_name === "ZA" &&
      postcode?.long_name === postal &&
      location &&
      validCoordinates(location.lat, location.lng)
    );
  });

  if (matches.length === 0) {
    throw new SearchError(
      "We could not confirm this street postal code. Please try another postal code.",
      404
    );
  }

  if (matches.length > 1) {
    const first = matches[0].geometry.location;

    const ambiguous = matches.some((match) =>
      calculateDistance(
        first.lat,
        first.lng,
        match.geometry.location.lat,
        match.geometry.location.lng
      ) > 1
    );

    if (ambiguous) {
      throw new SearchError(
        "This postal code matches multiple locations. Please try another nearby street postal code.",
        422
      );
    }
  }

  return matches[0].geometry.location;
}

// ========================================
// POST: SEARCH NEARBY PHARMACIES
// ========================================

export async function POST(
  request: NextRequest
) {
  try {
    let body;

    try {
      body = await request.json();
    } catch {
      return errorResponse(
        "Invalid search request.",
        400
      );
    }

    if (!body || typeof body !== "object") {
      return errorResponse(
        "Invalid search request.",
        400
      );
    }

    const postal =
      typeof body.postal === "string"
        ? body.postal.trim()
        : "";

    const service =
      typeof body.service === "string"
        ? body.service
        : "all";

    // Validate South African postal code

    if (!/^\d{4}$/.test(postal)) {
      return errorResponse(
        "Please enter a valid four-digit postal code.",
        400
      );
    }

    // Validate selected healthcare service

    if (!VALID_SERVICES.includes(service)) {
      return errorResponse(
        "Please select a valid healthcare service.",
        400
      );
    }

    // Check directory readiness

    const availablePharmacies =
      pharmacies.filter((pharmacy) => {
        return (
          pharmacy.active === true &&
          validCoordinates(
            pharmacy.latitude,
            pharmacy.longitude
          ) &&
          Array.isArray(pharmacy.services)
        );
      });

    if (availablePharmacies.length === 0) {
      return errorResponse(
        "The pharmacy directory is currently being populated.",
        503
      );
    }

    // Convert postal code into GPS coordinates

    const location =
      await geocodePostalCode(postal);

    // Filter by healthcare service

    const eligiblePharmacies =
      availablePharmacies.filter(
        (pharmacy) =>
          service === "all" ||
          pharmacy.services.includes(service)
      );

    // Calculate distance to each pharmacy

    const nearbyPharmacies = eligiblePharmacies
      .map((pharmacy) => {
        const distance = calculateDistance(
          location.lat,
          location.lng,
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
          services: pharmacy.services,
          distance_km: distance,
        };
      })

      // Only pharmacies within 5 km

      .filter(
        (pharmacy) =>
          pharmacy.distance_km <= SEARCH_RADIUS_KM
      )

      // Nearest pharmacy first

      .sort(
        (a, b) =>
          a.distance_km - b.distance_km
      )

      // Round displayed distance

      .map((pharmacy) => ({
        ...pharmacy,
        distance_km: Number(
          pharmacy.distance_km.toFixed(2)
        ),
      }));

    return NextResponse.json(
      {
        success: true,
        postal,
        service,
        radius_km: SEARCH_RADIUS_KM,
        total: nearbyPharmacies.length,
        pharmacies: nearbyPharmacies,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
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

// ========================================
// GET: API HEALTH CHECK
// ========================================

export async function GET() {
  return NextResponse.json(
    {
      success: true,
      application: "PharmacyAppointments",
      status: "online",
      country: "South Africa",
      radius_km: SEARCH_RADIUS_KM,
      google_maps_configured: Boolean(
        process.env.GOOGLE_MAPS_API_KEY
      ),
      directory_records: pharmacies.length,
      database: "Static pharmacy directory",
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
