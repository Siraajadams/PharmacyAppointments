
"use client";

import { useState, type FormEvent } from "react";

const SEARCH_RADIUS_KM = 7;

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

// ==========================================
// TYPES
// ==========================================

type Pharmacy = {
  id: string | number;
  name: string;
  address: string;
  phone?: string | null;
  services: string[];
  distance_km: number;
};

type SearchResult = {
  postal: string;
  service?: string;
  radius_km?: number;
  total?: number;
  pharmacies: Pharmacy[];
};

// ==========================================
// HOMEPAGE
// ==========================================

export default function Home() {
  const [postal, setPostal] = useState("");
  const [service, setService] = useState("all");
  const [busy, setBusy] = useState(false);

  const [result, setResult] =
    useState<SearchResult | null>(null);

  const [error, setError] = useState("");

  const radius =
    result?.radius_km ?? SEARCH_RADIUS_KM;

  // ==========================================
  // SEARCH PHARMACIES
  // ==========================================

  async function search(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (busy) return;

    setError("");
    setResult(null);

    if (!/^\d{4}$/.test(postal)) {
      setError(
        "Please enter a valid four-digit postal code."
      );
      return;
    }

    setBusy(true);

    try {
      const response = await fetch(
        "/api/pharmacies",
        {
          method: "POST",

          headers: {
            "Content-Type": "application/json",
          },

          cache: "no-store",

          body: JSON.stringify({
            postal,
            service,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok || data.success === false) {
        throw new Error(
          data.error ||
          "Unable to search for pharmacies."
        );
      }

      if (!Array.isArray(data.pharmacies)) {
        throw new Error(
          "Invalid pharmacy directory response."
        );
      }

      setResult(data as SearchResult);

    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again."
      );

    } finally {
      setBusy(false);
    }
  }

  // ==========================================
  // BOOKING PAGE LINK
  // ==========================================

  function bookingLink(
    pharmacyId: string | number
  ) {
    return `/book/${encodeURIComponent(
      String(pharmacyId)
    )}`;
  }

  return (
    <>

      {/* ==================================
          HEADER
      ================================== */}

      <header>

        <div className="brand">

          <span className="cross">+</span>

          PharmacyAppointments

          <small>SOUTH AFRICA</small>

        </div>

      </header>

      <main>

        {/* ==================================
            HERO SECTION
        ================================== */}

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
            Search by postal code and discover
            pharmacies within a {radius} km radius.
          </p>

          <p>
            Request appointments for family planning,
            contraception, immunisations, HIV
            prevention and HPV screening.
          </p>

        </section>

        {/* ==================================
            PHARMACY SEARCH FORM
        ================================== */}

        <form onSubmit={search}>

          <h2>
            Find a pharmacy near you
          </h2>

          <label htmlFor="postal">
            Enter your street postal code
          </label>

          <input
            id="postal"
            type="text"
            inputMode="numeric"
            autoComplete="postal-code"
            placeholder="e.g. 7708"
            maxLength={4}
            pattern="[0-9]{4}"
            value={postal}
            disabled={busy}
            required
            onChange={(event) =>
              setPostal(
                event.target.value
                  .replace(/\D/g, "")
                  .slice(0, 4)
              )
            }
          />

          <fieldset disabled={busy}>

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
                    {item.icon}{" "}
                  </span>

                  {item.name}

                </label>

              ))}

            </div>

          </fieldset>

          <button
            type="submit"
            disabled={busy}
          >

            {busy
              ? "Searching for pharmacies..."
              : `Find pharmacies within ${radius} km`
            }

          </button>

          <small>
            Distances are measured from the postal
            code centre in a straight line.
          </small>

        </form>

        {/* ==================================
            SEARCH RESULTS
        ================================== */}

        <section aria-live="polite">

          {error && (

            <div
              className="notice"
              role="alert"
            >
              {error}
            </div>

          )}

          {result && (

            <>

              <h2>
                Pharmacies near {result.postal}
              </h2>

              <p>

                {result.pharmacies.length}{" "}

                participating{" "}

                {
                  result.pharmacies.length === 1
                    ? "pharmacy"
                    : "pharmacies"
                }{" "}

                found within {radius} km.

              </p>

              {result.pharmacies.length === 0 && (

                <div className="notice">

                  No participating pharmacies were
                  found within {radius} km for your
                  selected service and postal code.

                  Please try another search.

                </div>

              )}

              {/* ==================================
                  INDIVIDUAL PHARMACY CARDS
              ================================== */}

              {result.pharmacies.map((pharmacy) => (

                <article key={pharmacy.id}>

                  <h3>
                    {pharmacy.name}
                  </h3>

                  <p>
                    📍 {pharmacy.address}
                  </p>

                  <strong>

                    {
                      Number.isFinite(
                        pharmacy.distance_km
                      )
                        ? `${pharmacy.distance_km.toFixed(1)} km away`
                        : "Distance unavailable"
                    }

                  </strong>

                  <h4>
                    Available healthcare services
                  </h4>

                  <div className="services">

                    {pharmacy.services.map((id) => {

                      const item = services.find(
                        (entry) =>
                          entry.id === id
                      );

                      return (

                        <div
                          className="option"
                          key={id}
                        >

                          {item?.icon}{" "}

                          {item?.name || id}

                        </div>

                      );

                    })}

                  </div>

                  {/* ==================================
                      CONTACT PHARMACY
                  ================================== */}

                  {pharmacy.phone && (

                    <p>

                      <a
                        href={`tel:${pharmacy.phone}`}
                      >
                        📞 Contact pharmacy
                      </a>

                    </p>

                  )}

                  {/* ==================================
                      GOOGLE MAPS DIRECTIONS
                  ================================== */}

                  <p>

                    <a
                      href={
                        "https://www.google.com/maps/search/?api=1&query=" +
                        encodeURIComponent(
                          pharmacy.name +
                          " " +
                          pharmacy.address
                        )
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                    >

                      📍 Get directions

                    </a>

                  </p>

                  {/* ==================================
                      ONLINE APPOINTMENT BOOKING
                  ================================== */}

                  <div className="booking-actions">

                    <a
                      href={bookingLink(pharmacy.id)}
                      className="book-appointment"
                    >

                      📅 Book an appointment

                    </a>

                    <small
                      className="booking-description"
                    >

                      Register as a patient, select
                      one or more healthcare services
                      and request your preferred
                      appointment date and time.

                    </small>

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

                  {/* ==================================
                      APPOINTMENT INFORMATION
                  ================================== */}

                  <p className="booking-note">

                    Appointment requests are subject
                    to confirmation by the pharmacy.

                  </p>

                </article>

              ))}

            </>

          )}

        </section>

        {/* ==================================
            HOW ONLINE BOOKING WORKS
        ================================== */}

        <section>

          <h2>
            How online appointment booking works
          </h2>

          <div className="booking-steps">

            <div className="booking-step">

              <span className="step-number">
                1
              </span>

              <h3>Find a pharmacy</h3>

              <p>
                Search using your street postal code
                and preferred healthcare service.
              </p>

            </div>

            <div className="booking-step">

              <span className="step-number">
                2
              </span>

              <h3>Register your details</h3>

              <p>
                Register using your SA ID, passport
                or the no identity available option.
              </p>

            </div>

            <div className="booking-step">

              <span className="step-number">
                3
              </span>

              <h3>Select your services</h3>

              <p>
                Choose one or more healthcare services
                and your preferred appointment date
                and time.
              </p>

            </div>

            <div className="booking-step">

              <span className="step-number">
                4
              </span>

              <h3>Await confirmation</h3>

              <p>
                The pharmacy will review your
                appointment request and confirm
                availability.
              </p>

            </div>

          </div>

        </section>

        {/* ==================================
            HEALTHCARE SERVICES
        ================================== */}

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
              counselling and family planning support
              at participating community pharmacies.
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
              within 72 hours.

              Do not wait for an online appointment
              confirmation.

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

        {/* ==================================
            PATIENT ACCESS INFORMATION
        ================================== */}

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
            eligibility, fees and medical aid coverage
            are subject to pharmacy and scheme
            verification.
          </small>

        </section>

        {/* ==================================
            PHARMACY NETWORK
        ================================== */}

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
            Pharmacy registration is coming soon.
          </small>

        </section>

      </main>

      {/* ==================================
          FOOTER
      ================================== */}

      <footer>

        <strong>
          PharmacyAppointments South Africa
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

      {/* ==================================
          ADDITIONAL BOOKING STYLES
      ================================== */}

      <style jsx>{`

        .booking-actions {
          margin-top: 22px;
        }

        .book-appointment {
          display: block;
          width: 100%;
          box-sizing: border-box;
          background: #14675e;
          color: #ffffff;
          padding: 17px 20px;
          border-radius: 10px;
          text-align: center;
          text-decoration: none;
          font-size: 16px;
          font-weight: 700;
          transition: background 0.2s ease;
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

        .check-appointment {
          display: block;
          border: 1px solid #14675e;
          color: #14675e;
          text-decoration: none;
          font-weight: 600;
          text-align: center;
          padding: 13px;
          border-radius: 9px;
          margin-top: 12px;
          background: white;
        }

        .check-appointment:hover {
          background: #edf6f3;
        }

        .booking-note {
          font-size: 13px;
          color: #607773;
          text-align: center;
          margin-top: 14px;
        }

        .booking-steps {
          display: grid;
          grid-template-columns:
            repeat(4, minmax(0, 1fr));
          gap: 16px;
          margin-top: 20px;
        }

        .booking-step {
          background: #ffffff;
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

          .booking-steps {
            grid-template-columns: 1fr;
          }

          .book-appointment {
            padding: 16px;
            font-size: 15px;
          }

        }

      `}</style>

    </>
  );
}
