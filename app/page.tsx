"use client";

import { useRef, useState, type FormEvent } from "react";

const services = [
  {
    id: "all",
    name: "All healthcare services",
    icon: "🏥",
  },
  {
    id: "family_planning",
    name: "Family Planning & Contraception",
    icon: "💊",
  },
  {
    id: "immunisations",
    name: "Immunisations",
    icon: "💉",
  },
  {
    id: "hiv_prep_pep",
    name: "HIV PrEP & PEP",
    icon: "🛡️",
  },
  {
    id: "hpv_screening",
    name: "HPV Screening",
    icon: "❤️",
  },
];

type Pharmacy = {
  id: string | number;
  name: string;
  address: string;
  suburb: string;
  city: string;
  province: string;
  postal_code: string;
  phone: string | null;
  services: string[];
  latitude: number;
  longitude: number;
  distance_km: number | null;
  booking_status:
    | "available"
    | "unavailable"
    | "unknown";
};

type SearchFilters = {
  q: string;
  service: string;
  radius_km: number;
  online_only: boolean;
  latitude?: number;
  longitude?: number;
};

type SearchResult = {
  pharmacies: Pharmacy[];
  total: number;
  page: number;
  page_size: number;
  radius_km: number | null;
  warning: string | null;
  attribution: string | null;
};

export default function Home() {
  const [query, setQuery] = useState("");
  const [service, setService] = useState("all");
  const [radius, setRadius] = useState(10);

  const [onlineOnly, setOnlineOnly] =
    useState(false);

  const [busy, setBusy] = useState(false);

  const [locating, setLocating] =
    useState(false);

  const [result, setResult] =
    useState<SearchResult | null>(null);

  const [submitted, setSubmitted] =
    useState<SearchFilters | null>(null);

  const [error, setError] = useState("");

  const controller =
    useRef<AbortController | null>(null);

  const generation = useRef(0);

  // ==========================================
  // SEARCH LIVE PHARMACY DATABASE
  // ==========================================

  async function search(
    filters: SearchFilters,
    page = 1
  ) {
    const id = ++generation.current;

    controller.current?.abort();

    const abort = new AbortController();

    controller.current = abort;

    setLocating(false);
    setBusy(true);
    setError("");
    setResult(null);
    setSubmitted(filters);

    try {
      const response = await fetch(
        "/api/pharmacies/directory",
        {
          method: "POST",

          headers: {
            "Content-Type": "application/json",
          },

          cache: "no-store",

          body: JSON.stringify({
            ...filters,
            page,
          }),

          signal: abort.signal,
        }
      );

      const data = await response.json();

      if (
        !response.ok ||
        data.success !== true ||
        !Array.isArray(data.pharmacies)
      ) {
        throw new Error(
          data.error ||
          "Unable to search for pharmacies."
        );
      }

      if (id === generation.current) {
        setResult(data as SearchResult);
      }
    } catch (err: unknown) {
      if (
        id === generation.current &&
        !abort.signal.aborted
      ) {
        setError(
          err instanceof Error
            ? err.message
            : "Something went wrong. Please try again."
        );
      }
    } finally {
      if (id === generation.current) {
        setBusy(false);
      }
    }
  }

  // ==========================================
  // SEARCH BY PHARMACY NAME OR LOCATION
  // ==========================================

  function submit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (busy || locating) return;

    if (
      !query.trim() &&
      service === "all" &&
      !onlineOnly
    ) {
      setResult(null);

      setError(
        "Enter a pharmacy name, suburb, town or postal code, or select a healthcare service."
      );

      return;
    }

    void search({
      q: query.trim(),
      service,
      radius_km: radius,
      online_only: onlineOnly,
    });
  }

  // ==========================================
  // FIND PHARMACIES NEAR ME
  // ==========================================

  function nearMe() {
    if (busy || locating) return;

    const id = ++generation.current;

    controller.current?.abort();

    setResult(null);
    setError("");

    if (!navigator.geolocation) {
      setError(
        "Location is not available on this device. Enter a suburb or postal code instead."
      );

      return;
    }

    setLocating(true);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (id !== generation.current) return;

        setQuery("");

        void search({
          q: "",
          service,
          radius_km: radius,
          online_only: onlineOnly,
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
      },

      () => {
        if (id !== generation.current) return;

        setLocating(false);

        setError(
          "Unable to access your location. Please enter a suburb or postal code instead."
        );
      },

      {
        enableHighAccuracy: false,
        timeout: 12000,
        maximumAge: 60000,
      }
    );
  }

  // ==========================================
  // EXISTING BOOKING PAGE
  // ==========================================

  function bookingLink(
    pharmacyId: string | number
  ) {
    return (
      "/book/" +
      encodeURIComponent(String(pharmacyId))
    );
  }

  const pages = result
    ? Math.ceil(
        result.total / result.page_size
      )
    : 0;

  const disabled = busy || locating;

  return (
    <>
      {/* HEADER */}

      <header>
        <div className="brand">
          <span className="cross">+</span>
          PharmacyAppointments
        </div>

        <a
          className="header-search"
          href="#find-a-pharmacy"
        >
          Find a pharmacy
        </a>
      </header>

      <main>
        {/* HERO SECTION */}

        <section className="hero">
          <span className="tag">
            COMMUNITY PHARMACY HEALTHCARE
          </span>

          <h1>
            Healthcare closer to home.
          </h1>

          <p>
            Find participating community pharmacies
            offering professional healthcare services
            near you.
          </p>

          <p>
            Search by pharmacy name, suburb, town,
            postal code or your current location.
          </p>

          <p>
            Request appointments for contraception,
            immunisations, HIV prevention and HPV
            screening.
          </p>
        </section>

        {/* ENHANCED PHARMACY SEARCH */}

        <form
          id="find-a-pharmacy"
          className="home-search"
          onSubmit={submit}
        >
          <h2>
            Find a pharmacy near you
          </h2>

          <label htmlFor="pharmacy-query">
            Pharmacy name or location
          </label>

          <input
            id="pharmacy-query"
            type="search"
            placeholder="e.g. Palmyra Pharmacy, Claremont or 7708"
            maxLength={120}
            value={query}
            disabled={disabled}
            onChange={(event) =>
              setQuery(event.target.value)
            }
          />

          <fieldset disabled={disabled}>
            <legend>
              Select a healthcare service
            </legend>

            <div className="services">
              {services.map((item) => (
                <label
                  key={item.id}
                  className={
                    "option " +
                    (
                      service === item.id
                        ? "selected"
                        : ""
                    )
                  }
                >
                  <input
                    type="radio"
                    name="service"
                    value={item.id}
                    checked={service === item.id}
                    onChange={() =>
                      setService(item.id)
                    }
                  />

                  <span>
                    {item.icon}
                  </span>

                  {item.name}
                </label>
              ))}
            </div>
          </fieldset>

          {/* RADIUS AND ONLINE BOOKING FILTERS */}

          <div className="search-filters">
            <label htmlFor="search-radius">
              Nearby search radius

              <select
                id="search-radius"
                value={radius}
                disabled={disabled}
                onChange={(event) =>
                  setRadius(
                    Number(event.target.value)
                  )
                }
              >
                {[5, 10, 25, 50].map((km) => (
                  <option
                    key={km}
                    value={km}
                  >
                    {km} km
                  </option>
                ))}
              </select>
            </label>

            <label className="online-filter">
              <input
                type="checkbox"
                checked={onlineOnly}
                disabled={disabled}
                onChange={(event) =>
                  setOnlineOnly(
                    event.target.checked
                  )
                }
              />

              Only pharmacies accepting online
              appointment requests
            </label>
          </div>

          <div className="search-actions">
            <button
              type="submit"
              disabled={disabled}
            >
              {busy
                ? "Searching for pharmacies..."
                : "Search pharmacies"}
            </button>

            <button
              type="button"
              className="location-button"
              disabled={disabled}
              onClick={nearMe}
            >
              {locating
                ? "Finding your location..."
                : "Use my location"}
            </button>
          </div>

          <small>
            Radius applies to postal-code and
            current-location searches. Distances
            are straight-line estimates.
          </small>
        </form>

        {/* SEARCH RESULTS */}

        <section
          className="home-results"
          aria-live="polite"
          aria-busy={busy || locating}
        >
          {error && (
            <div
              className="notice"
              role="alert"
            >
              {error}
            </div>
          )}

          {busy && (
            <p>
              Searching the live pharmacy directory...
            </p>
          )}

          {locating && (
            <p>
              Getting your location...
            </p>
          )}

          {result && (
            <>
              <h2>
                {result.total}{" "}
                {result.total === 1
                  ? "pharmacy"
                  : "pharmacies"}{" "}
                found
              </h2>

              {submitted?.q && (
                <p>
                  Search: {submitted.q}
                </p>
              )}

              {result.radius_km !== null && (
                <p>
                  Within {result.radius_km} km
                  (straight-line distance).
                </p>
              )}

              {result.warning && (
                <div className="notice">
                  {result.warning}
                </div>
              )}

              {result.attribution && (
                <small>
                  Postal-code location:{" "}
                  {result.attribution}
                </small>
              )}

              {result.total === 0 && (
                <div className="notice">
                  No matching pharmacies found.
                  Try another location, a different
                  service or a larger nearby radius.
                </div>
              )}

              <div className="pharmacy-results-grid">
                {result.pharmacies.map(
                  (pharmacy) => (
                    <article
                      key={pharmacy.id}
                      className="pharmacy-result"
                    >
                      <div className="result-heading">
                        <h3>
                          {pharmacy.name}
                        </h3>

                        {pharmacy.distance_km !==
                          null && (
                          <strong>
                            {pharmacy.distance_km.toFixed(1)}
                            {" "}km away
                          </strong>
                        )}
                      </div>

                      <span
                        className={
                          "booking-status " +
                          (
                            pharmacy.booking_status ===
                            "available"
                              ? "is-available"
                              : ""
                          )
                        }
                      >
                        {pharmacy.booking_status ===
                        "available"
                          ? "Online appointment requests"
                          : pharmacy.booking_status ===
                            "unknown"
                          ? "Check booking availability"
                          : "Contact pharmacy directly"}
                      </span>

                      <p>
                        📍 {pharmacy.address}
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

                      <h4>
                        Available healthcare services
                      </h4>

                      <div className="result-services">
                        {pharmacy.services.map(
                          (id) => {
                            const item =
                              services.find(
                                (entry) =>
                                  entry.id === id
                              );

                            return (
                              <span key={id}>
                                {item?.icon}{" "}
                                {item?.name || id}
                              </span>
                            );
                          }
                        )}
                      </div>

                      {/* REQUEST APPOINTMENT */}

                      <div className="booking-actions">
                        {pharmacy.booking_status !==
                          "unavailable" && (
                          <>
                            <a
                              href={bookingLink(
                                pharmacy.id
                              )}
                              className="book-appointment"
                            >
                              {pharmacy.booking_status ===
                              "available"
                                ? "📅 Request an appointment"
                                : "Check appointment availability"}
                            </a>

                            <small
                              className="booking-description"
                            >
                              Register as a patient,
                              select your services and
                              request your preferred
                              appointment date and time.
                            </small>
                          </>
                        )}

                        {/* CONTACT AND DIRECTIONS */}

                        <div className="contact-actions">
                          {pharmacy.phone &&
                            /^[+0-9 ()-]{7,30}$/.test(
                              pharmacy.phone
                            ) && (
                              <a
                                href={
                                  "tel:" +
                                  pharmacy.phone.replace(
                                    /[^+0-9]/g,
                                    ""
                                  )
                                }
                              >
                                📞 Call pharmacy
                              </a>
                            )}

                          <a
                            href={
                              "https://www.google.com/maps/search/?api=1&query=" +
                              encodeURIComponent(
                                pharmacy.latitude +
                                  "," +
                                  pharmacy.longitude
                              )
                            }
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            📍 Directions
                          </a>
                        </div>

                        {/* CHECK EXISTING APPOINTMENT */}

                        <a
                          href={
                            bookingLink(pharmacy.id) +
                            "#check-appointment"
                          }
                          className="check-appointment"
                        >
                          Check existing appointment →
                        </a>
                      </div>

                      <p className="booking-note">
                        Appointment requests are
                        subject to confirmation by
                        the pharmacy.
                      </p>
                    </article>
                  )
                )}
              </div>

              {/* PAGINATION */}

              {pages > 1 && submitted && (
                <nav
                  className="result-pagination"
                  aria-label="Pharmacy search result pages"
                >
                  <button
                    type="button"
                    disabled={result.page <= 1}
                    onClick={() =>
                      void search(
                        submitted,
                        result.page - 1
                      )
                    }
                  >
                    Previous
                  </button>

                  <span>
                    Page {result.page} of {pages}
                  </span>

                  <button
                    type="button"
                    disabled={result.page >= pages}
                    onClick={() =>
                      void search(
                        submitted,
                        result.page + 1
                      )
                    }
                  >
                    Next
                  </button>
                </nav>
              )}
            </>
          )}
        </section>

        {/* HOW ONLINE BOOKING WORKS */}

        <section>
          <h2>
            How online appointment booking works
          </h2>

          <div className="booking-steps">
            <div className="booking-step">
              <span className="step-number">
                1
              </span>

              <h3>
                Find a pharmacy
              </h3>

              <p>
                Search by pharmacy name, location
                or postcode and preferred healthcare
                service.
              </p>
            </div>

            <div className="booking-step">
              <span className="step-number">
                2
              </span>

              <h3>
                Register your details
              </h3>

              <p>
                Register using your ID number,
                passport or the no identity available
                option.
              </p>
            </div>

            <div className="booking-step">
              <span className="step-number">
                3
              </span>

              <h3>
                Select your services
              </h3>

              <p>
                Choose one or more healthcare
                services and your preferred
                appointment date and time.
              </p>
            </div>

            <div className="booking-step">
              <span className="step-number">
                4
              </span>

              <h3>
                Await confirmation
              </h3>

              <p>
                The pharmacy will review your
                appointment request and confirm
                availability.
              </p>
            </div>
          </div>
        </section>

        {/* HEALTHCARE SERVICES */}

        <section>
          <h2>
            Our healthcare services
          </h2>

          <article>
            <h3>
              💊 Family Planning & Contraception
            </h3>

            <p>
              Access contraceptive services,
              counselling and family planning
              support at participating community
              pharmacies.
            </p>

            <p>
              Services may include contraceptive
              initiation, repeat contraception and
              follow-up consultations.
            </p>
          </article>

          <article>
            <h3>
              💉 Immunisations
            </h3>

            <p>
              Find pharmacies offering vaccination
              services for children and adults.
            </p>

            <p>
              Request appointments for routine
              immunisations, catch-up vaccinations
              and follow-up visits.
            </p>
          </article>

          <article>
            <h3>
              🛡️ HIV Prevention
            </h3>

            <p>
              Access HIV testing, PrEP and PEP
              services through appropriately
              authorised healthcare professionals.
            </p>

            <p className="urgent-note">
              <strong>Need HIV PEP?</strong>{" "}

              Seek urgent medical care following
              possible HIV exposure. PEP must be
              started as soon as possible and
              within 72 hours. Do not wait for
              an online appointment confirmation.
            </p>
          </article>

          <article>
            <h3>
              ❤️ HPV Screening
            </h3>

            <p>
              Find participating pharmacies offering
              HPV screening and cervical cancer
              prevention services.
            </p>
          </article>
        </section>

        {/* PATIENT ACCESS INFORMATION */}

        <section className="notice">
          <h3>
            Healthcare access for everyone
          </h3>

          <p>
            Patients can request appointments using
            a South African ID, passport or without
            an identity document.
          </p>

          <p>
            The registration process supports
            Department of Health patients and
            medical aid members.
          </p>

          <small>
            Healthcare service availability,
            eligibility, fees and medical aid
            coverage are subject to pharmacy and
            scheme verification.
          </small>
        </section>

        {/* PHARMACY NETWORK REGISTRATION */}

        <section className="notice">
          <h3>
            Are you a community pharmacy?
          </h3>

          <p>
            Join our national pharmacy healthcare
            network and make your clinical services
            more accessible.
          </p>

          <small>
            Pharmacy owners can email{" "}
            <a
              href="mailto:info@pharmacyappointments.co"
            >
              info@pharmacyappointments.co
            </a>.
          </small>
        </section>
      </main>

      {/* FOOTER */}

      <footer>
        <strong>
          PharmacyAppointments
        </strong>

        <p>
          Connecting patients to community
          pharmacy healthcare services.
        </p>

        <small>
          © {new Date().getFullYear()}{" "}
          PharmacyAppointments.
          All rights reserved.
        </small>
      </footer>

      {/* HOMEPAGE STYLES */}

      <style jsx>{`
        header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 12px;
        }

        .header-search {
          color: #14675e;
          font-size: 14px;
          font-weight: 700;
          text-decoration: none;
          padding: 8px 0;
        }

        .home-search {
          scroll-margin-top: 110px;
        }

        .home-search #pharmacy-query {
          width: 100%;
          max-width: none;
          box-sizing: border-box;
          font-size: 16px;
          letter-spacing: normal;
        }

        .search-filters {
          display: grid;
          grid-template-columns: 1fr 2fr;
          gap: 20px;
          align-items: end;
          margin: 20px 0;
        }

        .search-filters select {
          display: block;
          width: 100%;
          box-sizing: border-box;
          margin-top: 8px;
          padding: 13px;
          border: 1px solid #cbdcd7;
          border-radius: 9px;
          background: white;
          color: #153a35;
          font: inherit;
        }

        .online-filter {
          display: flex;
          align-items: center;
          gap: 10px;
          font-size: 14px;
          line-height: 1.5;
        }

        .online-filter input {
          width: 18px;
          height: 18px;
          margin: 0;
          flex-shrink: 0;
          accent-color: #14675e;
        }

        .search-actions {
          display: grid;
          grid-template-columns: 2fr 1fr;
          gap: 12px;
          margin-bottom: 12px;
        }

        .search-actions button {
          width: 100%;
          margin: 0;
          box-sizing: border-box;
          min-height: 48px;
        }

        .search-actions .location-button {
          color: #14675e;
          border: 1px solid #14675e;
          background: white;
        }

        .search-actions button:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .pharmacy-results-grid {
          display: grid;
          grid-template-columns:
            repeat(
              auto-fit,
              minmax(min(100%, 340px), 1fr)
            );
          gap: 16px;
          margin-top: 16px;
        }

        .pharmacy-result {
          margin: 0;
          border: 1px solid #dbe8e4;
          border-radius: 14px;
          background: white;
          min-width: 0;
        }

        .result-heading {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 10px;
        }

        .result-heading h3 {
          overflow-wrap: anywhere;
          margin: 0 0 10px;
        }

        .result-heading strong {
          flex-shrink: 0;
          color: #14675e;
          font-size: 13px;
        }

        .booking-status {
          display: inline-block;
          background: #eef2ef;
          color: #526663;
          border-radius: 20px;
          padding: 6px 10px;
          font-size: 12px;
        }

        .booking-status.is-available {
          background: #dcf4e8;
          color: #17613c;
        }

        .result-services {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .result-services span {
          display: inline-block;
          padding: 7px 10px;
          background: #f0f7f4;
          border: 1px solid #dbe8e4;
          border-radius: 7px;
          font-size: 12px;
        }

        .booking-actions {
          margin-top: 22px;
        }

        .book-appointment {
          display: block;
          width: 100%;
          box-sizing: border-box;
          background: #14675e;
          color: #fff;
          padding: 17px 20px;
          border-radius: 10px;
          text-align: center;
          text-decoration: none;
          font-size: 16px;
          font-weight: 700;
        }

        .book-appointment:hover {
          background: #0f514a;
        }

        .book-appointment:focus-visible,
        .check-appointment:focus-visible {
          outline: 3px solid #73b6ad;
          outline-offset: 3px;
        }

        .booking-description {
          display: block;
          text-align: center;
          line-height: 1.6;
          color: #526663;
          margin: 12px 0;
        }

        .contact-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 12px;
        }

        .contact-actions a,
        .check-appointment {
          display: block;
          border: 1px solid #14675e;
          color: #14675e;
          text-decoration: none;
          font-weight: 600;
          text-align: center;
          padding: 13px;
          border-radius: 9px;
          background: white;
        }

        .contact-actions a {
          flex: 1 1 auto;
          font-size: 13px;
        }

        .check-appointment {
          margin-top: 12px;
        }

        .check-appointment:hover,
        .contact-actions a:hover {
          background: #edf6f3;
        }

        .booking-note {
          font-size: 13px;
          color: #607773;
          text-align: center;
          margin-top: 14px;
        }

        .result-pagination {
          display: flex;
          justify-content: center;
          align-items: center;
          flex-wrap: wrap;
          gap: 12px;
          margin: 20px 0;
        }

        .result-pagination button {
          width: auto;
          margin: 0;
        }

        .booking-steps {
          display: grid;
          grid-template-columns:
            repeat(4, minmax(0, 1fr));
          gap: 16px;
          margin-top: 20px;
        }

        .booking-step {
          background: #fff;
          border: 1px solid #dbe8e4;
          border-radius: 14px;
          padding: 22px;
        }

        .step-number {
          width: 38px;
          height: 38px;
          border-radius: 50%;
          background: #14675e;
          color: white;
          display: flex;
          align-items: center;
          justify-content: center;
          font-weight: 700;
          margin-bottom: 15px;
        }

        .booking-step h3 {
          font-size: 17px;
          color: #14675e;
          margin: 12px 0;
        }

        .booking-step p {
          font-size: 14px;
          line-height: 1.6;
          color: #526663;
        }

        .urgent-note {
          border-left: 4px solid #b45309;
          background: #fff7ed;
          color: #92400e;
          padding: 14px;
          border-radius: 7px;
          line-height: 1.6;
        }

        @media (max-width: 900px) {
          .booking-steps {
            grid-template-columns:
              repeat(2, minmax(0, 1fr));
          }
        }

        @media (max-width: 600px) {
          .search-filters,
          .search-actions,
          .booking-steps {
            grid-template-columns: 1fr;
          }

          .book-appointment {
            padding: 16px;
            font-size: 15px;
          }

          .header-search {
            font-size: 13px;
          }
        }
      `}</style>
    </>
  );
}
