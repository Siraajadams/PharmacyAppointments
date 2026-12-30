"use client";

import { useRef, useState } from "react";
import type { FormEvent } from "react";

const SERVICES: Record<string, string> = {
  all: "All healthcare services",
  family_planning:
    "Family planning & contraception",
  immunisations: "Immunisations",
  hiv_prep_pep: "HIV PrEP & PEP",
  hpv_screening: "HPV screening",
};

type Pharmacy = {
  id: string;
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

type Search = {
  q: string;
  service: string;
  radius_km: number;
  online_only: boolean;
  latitude?: number;
  longitude?: number;
};

type Results = {
  pharmacies: Pharmacy[];
  total: number;
  page: number;
  page_size: number;
  radius_km: number | null;
  warning: string | null;
  attribution: string | null;
};

export default function FindPharmacyPage() {
  const [q, setQ] = useState("");
  const [service, setService] = useState("all");
  const [radius, setRadius] = useState(10);

  const [onlineOnly, setOnlineOnly] =
    useState(false);

  const [loading, setLoading] =
    useState(false);

  const [locating, setLocating] =
    useState(false);

  const [error, setError] = useState("");

  const [results, setResults] =
    useState<Results | null>(null);

  const [submitted, setSubmitted] =
    useState<Search | null>(null);

  const controller =
    useRef<AbortController | null>(null);

  const generation = useRef(0);

  // ==========================================
  // SEARCH LIVE PHARMACY DATABASE
  // ==========================================

  async function search(
    filters: Search,
    page = 1
  ) {
    const id = ++generation.current;

    controller.current?.abort();

    const abort = new AbortController();

    controller.current = abort;

    setLocating(false);
    setLoading(true);
    setError("");
    setResults(null);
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
          "Unable to search pharmacies."
        );
      }

      if (id === generation.current) {
        setResults(data);
      }
    } catch (e) {
      if (
        id === generation.current &&
        !abort.signal.aborted
      ) {
        setError(
          e instanceof Error
            ? e.message
            : "Unable to search pharmacies."
        );
      }
    } finally {
      if (id === generation.current) {
        setLoading(false);
      }
    }
  }

  function submit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    void search({
      q: q.trim(),
      service,
      radius_km: radius,
      online_only: onlineOnly,
    });
  }

  // ==========================================
  // FIND PHARMACIES NEAR ME
  // ==========================================

  function nearMe() {
    const id = ++generation.current;

    controller.current?.abort();

    setLoading(false);
    setResults(null);
    setError("");

    if (!navigator.geolocation) {
      setError(
        "Location is unavailable on this device. Enter your suburb or postal code."
      );

      return;
    }

    setLocating(true);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (id !== generation.current) return;

        setQ("");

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
          "Location access was unavailable. Enter your suburb or postal code instead."
        );
      },

      {
        enableHighAccuracy: false,
        timeout: 12000,
        maximumAge: 60000,
      }
    );
  }

  const pages = results
    ? Math.ceil(
        results.total / results.page_size
      )
    : 0;

  return (
    <main className="pa-directory">
      <header className="pa-top">
        <a href="/" className="pa-brand">
          PharmacyAppointments
        </a>

        <a href="/">Home</a>
      </header>

      <section className="pa-intro">
        <div className="pa-wrap">
          <p className="pa-country">
            Community pharmacy · South Africa
          </p>

          <h1>Find a pharmacy</h1>

          <p>
            Find a participating pharmacy by
            name, suburb, town or postal code.
          </p>

          <form
            className="pa-form"
            onSubmit={submit}
          >
            <label className="pa-query">
              Pharmacy name or location

              <input
                type="search"
                value={q}
                onChange={(e) =>
                  setQ(e.target.value)
                }
                maxLength={120}
                placeholder="e.g. Claremont or Palmyra Pharmacy"
              />
            </label>

            <div className="pa-filters">
              <label>
                Healthcare service

                <select
                  value={service}
                  onChange={(e) =>
                    setService(e.target.value)
                  }
                >
                  {Object.entries(SERVICES).map(
                    ([value, name]) => (
                      <option
                        key={value}
                        value={value}
                      >
                        {name}
                      </option>
                    )
                  )}
                </select>
              </label>

              <label>
                Nearby search radius

                <select
                  value={radius}
                  onChange={(e) =>
                    setRadius(
                      Number(e.target.value)
                    )
                  }
                >
                  {[5, 10, 25, 50].map(
                    (km) => (
                      <option
                        key={km}
                        value={km}
                      >
                        {km} km
                      </option>
                    )
                  )}
                </select>
              </label>
            </div>

            <p className="pa-note">
              Radius applies to postal-code and
              device-location searches only.
            </p>

            <label className="pa-check">
              <input
                type="checkbox"
                checked={onlineOnly}
                onChange={(e) =>
                  setOnlineOnly(e.target.checked)
                }
              />

              Only pharmacies accepting online
              appointment requests
            </label>

            <div className="pa-actions">
              <button
                type="submit"
                disabled={loading || locating}
              >
                {loading
                  ? "Searching…"
                  : "Search pharmacies"}
              </button>

              <button
                type="button"
                className="pa-secondary"
                onClick={nearMe}
                disabled={loading || locating}
              >
                {locating
                  ? "Finding your location…"
                  : "Use my location"}
              </button>
            </div>
          </form>
        </div>
      </section>

      <section
        className="pa-wrap pa-results"
        aria-live="polite"
        aria-busy={loading}
      >
        {error && (
          <p
            className="pa-error"
            role="alert"
          >
            {error}
          </p>
        )}

        {loading && (
          <p>
            Searching the live pharmacy directory…
          </p>
        )}

        {results && (
          <>
            <h2>
              {results.total}{" "}
              {results.total === 1
                ? "pharmacy"
                : "pharmacies"}{" "}
              found
            </h2>

            {results.radius_km !== null && (
              <p>
                Within {results.radius_km} km
                (straight-line distance).
              </p>
            )}

            {results.warning && (
              <p className="pa-notice">
                {results.warning}
              </p>
            )}

            {results.attribution && (
              <p className="pa-note">
                Postal-code location:{" "}
                {results.attribution}
              </p>
            )}

            {!results.total && (
              <div className="pa-notice">
                No matching pharmacies found.
                Try another location, a larger
                radius or a different service.
              </div>
            )}

            <div className="pa-grid">
              {results.pharmacies.map((p) => (
                <article
                  key={p.id}
                  className="pa-card"
                >
                  <div className="pa-card-title">
                    <h3>{p.name}</h3>

                    {p.distance_km !== null && (
                      <span className="pa-distance">
                        {p.distance_km.toFixed(1)} km
                      </span>
                    )}
                  </div>

                  <div
                    className={
                      p.booking_status === "available"
                        ? "pa-status available"
                        : "pa-status"
                    }
                  >
                    {p.booking_status === "available"
                      ? "Online appointment requests"
                      : p.booking_status === "unknown"
                      ? "Check booking availability"
                      : "Contact pharmacy directly"}
                  </div>

                  <p className="pa-address">
                    {p.address}
                  </p>

                  <p className="pa-location">
                    {[
                      p.suburb,
                      p.city,
                      p.province,
                      p.postal_code,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </p>

                  <div className="pa-tags">
                    {p.services.map((s) => (
                      <span key={s}>
                        {SERVICES[s] || s}
                      </span>
                    ))}
                  </div>

                  <div className="pa-links">
                    {p.booking_status !==
                      "unavailable" && (
                      <a
                        className="pa-primary"
                        href={
                          "/book/" +
                          encodeURIComponent(p.id)
                        }
                      >
                        {p.booking_status ===
                        "available"
                          ? "Request appointment"
                          : "Check appointments"}
                      </a>
                    )}

                    {p.phone &&
                      /^[+0-9 ()-]{7,30}$/.test(
                        p.phone
                      ) && (
                        <a
                          className="pa-secondary pa-link"
                          href={
                            "tel:" +
                            p.phone.replace(
                              /[^+0-9]/g,
                              ""
                            )
                          }
                        >
                          Call pharmacy
                        </a>
                      )}

                    <a
                      className="pa-secondary pa-link"
                      href={
                        "https://www.google.com/maps/search/?api=1&query=" +
                        encodeURIComponent(
                          p.latitude +
                            "," +
                            p.longitude
                        )
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Directions
                    </a>
                  </div>
                </article>
              ))}
            </div>

            {pages > 1 && submitted && (
              <nav
                className="pa-pagination"
                aria-label="Search result pages"
              >
                <button
                  className="pa-secondary"
                  disabled={results.page <= 1}
                  onClick={() =>
                    void search(
                      submitted,
                      results.page - 1
                    )
                  }
                >
                  Previous
                </button>

                <span>
                  Page {results.page} of {pages}
                </span>

                <button
                  className="pa-secondary"
                  disabled={
                    results.page >= pages
                  }
                  onClick={() =>
                    void search(
                      submitted,
                      results.page + 1
                    )
                  }
                >
                  Next
                </button>
              </nav>
            )}
          </>
        )}

        {!results && !loading && !error && (
          <p className="pa-note">
            Search to view participating
            pharmacies and their verified
            services.
          </p>
        )}
      </section>

      <style jsx global>{`
        .pa-directory {
          color: #153a35;
          background: #f8faf9;
          min-height: 100vh;
          font-family: Arial, sans-serif;
        }

        .pa-directory * {
          box-sizing: border-box;
        }

        .pa-directory a {
          color: #075e59;
        }

        .pa-directory .pa-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          padding: 20px
            max(22px, calc((100vw - 1120px) / 2));
          background: white;
          border-bottom: 1px solid #dbe8e3;
        }

        .pa-directory .pa-brand {
          font-size: 20px;
          font-weight: 800;
          text-decoration: none;
          color: #075e59;
        }

        .pa-directory .pa-wrap {
          max-width: 1120px;
          margin: 0 auto;
          padding: 24px;
        }

        .pa-directory .pa-intro {
          background: #e7f3ef;
          padding: 30px 0 32px;
        }

        .pa-directory .pa-country {
          font-size: 13px;
          font-weight: 600;
          color: #49655e;
          margin: 0 0 12px;
        }

        .pa-directory h1 {
          font-size: clamp(34px, 5vw, 54px);
          line-height: 1.08;
          letter-spacing: -1.4px;
          margin: 0 0 12px;
          color: #113d36;
        }

        .pa-directory h2 {
          font-size: 24px;
          color: #143f37;
          margin: 0 0 12px;
        }

        .pa-directory h3 {
          font-size: 19px;
          line-height: 1.35;
          margin: 0;
          overflow-wrap: anywhere;
        }

        .pa-directory p {
          line-height: 1.55;
          margin: 10px 0;
        }

        .pa-directory .pa-form {
          background: white;
          border: 1px solid #cddfd7;
          border-radius: 18px;
          padding: 24px;
          margin-top: 22px;
          box-shadow: 0 6px 18px #174e3410;
        }

        .pa-directory label {
          display: flex;
          flex-direction: column;
          gap: 8px;
          font-size: 14px;
          font-weight: 600;
        }

        .pa-directory input,
        .pa-directory select {
          width: 100%;
          font: inherit;
          color: #153a35;
          background: white;
          border: 1px solid #afc4ba;
          border-radius: 8px;
          padding: 12px;
          min-height: 46px;
        }

        .pa-directory input:focus,
        .pa-directory select:focus,
        .pa-directory button:focus-visible,
        .pa-directory a:focus-visible {
          outline: 3px solid #5abf9b;
          outline-offset: 2px;
        }

        .pa-directory .pa-filters {
          display: grid;
          grid-template-columns: 2fr 1fr;
          gap: 12px;
          margin-top: 16px;
        }

        .pa-directory .pa-check {
          display: flex;
          flex-direction: row;
          align-items: center;
          margin: 16px 0;
          font-weight: 500;
        }

        .pa-directory .pa-check input {
          width: 18px;
          min-height: 18px;
          padding: 0;
          accent-color: #075e59;
          flex-shrink: 0;
        }

        .pa-directory .pa-actions,
        .pa-directory .pa-links,
        .pa-directory .pa-pagination {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          align-items: center;
        }

        .pa-directory button,
        .pa-directory .pa-primary,
        .pa-directory .pa-link {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          padding: 12px 16px;
          border-radius: 8px;
          font-weight: 650;
          font-size: 14px;
          text-decoration: none;
          cursor: pointer;
          border: 1px solid #075e59;
          background: #075e59;
          color: white;
          min-height: 44px;
        }

        .pa-directory button:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }

        .pa-directory .pa-secondary {
          background: white;
          border: 1px solid #b6cdc4;
          color: #075e59;
        }

        .pa-directory .pa-note {
          font-size: 13px;
          color: #506b61;
        }

        .pa-directory .pa-results {
          padding-top: 32px;
          padding-bottom: 48px;
        }

        .pa-directory .pa-grid {
          display: grid;
          grid-template-columns:
            repeat(
              auto-fit,
              minmax(min(100%, 310px), 1fr)
            );
          gap: 16px;
          margin-top: 18px;
        }

        .pa-directory .pa-card {
          display: flex;
          flex-direction: column;
          gap: 10px;
          background: white;
          border: 1px solid #d5e3dc;
          border-radius: 14px;
          padding: 20px;
          box-shadow: 0 3px 12px #153a3509;
        }

        .pa-directory .pa-card-title {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 12px;
        }

        .pa-directory .pa-distance {
          white-space: nowrap;
          color: #075e59;
          font-weight: 700;
          font-size: 13px;
        }

        .pa-directory .pa-address {
          margin: 2px 0 0;
          color: #31524a;
        }

        .pa-directory .pa-location {
          margin: 0;
          font-size: 13px;
          color: #61776f;
        }

        .pa-directory .pa-status {
          align-self: flex-start;
          font-size: 12px;
          background: #eef2ef;
          color: #4b6157;
          padding: 5px 9px;
          border-radius: 20px;
        }

        .pa-directory .pa-status.available {
          background: #d9f2e6;
          color: #145c3a;
        }

        .pa-directory .pa-tags {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          margin: 4px 0;
        }

        .pa-directory .pa-tags span {
          background: #f1f6f4;
          border: 1px solid #dbe8e2;
          color: #36574d;
          font-size: 12px;
          border-radius: 6px;
          padding: 5px 8px;
        }

        .pa-directory .pa-links {
          margin-top: auto;
          padding-top: 12px;
        }

        .pa-directory .pa-error,
        .pa-directory .pa-notice {
          padding: 14px;
          border-radius: 8px;
          border: 1px solid #ead6ad;
          background: #fff8e8;
          color: #704b12;
        }

        .pa-directory .pa-error {
          background: #fff1f0;
          color: #a3312d;
          border-color: #f1c5c1;
        }

        .pa-directory .pa-pagination {
          justify-content: center;
          margin-top: 26px;
        }

        @media (max-width: 600px) {
          .pa-directory .pa-wrap {
            padding: 18px;
          }

          .pa-directory .pa-form {
            padding: 16px;
          }

          .pa-directory .pa-filters {
            grid-template-columns: 1fr;
          }

          .pa-directory .pa-actions > button {
            flex: 1 1 100%;
          }

          .pa-directory .pa-top {
            padding: 16px;
          }

          .pa-directory .pa-brand {
            font-size: 17px;
          }
        }
      `}</style>
    </main>
  );
}
