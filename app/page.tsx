
"use client";

import { useState, type FormEvent } from "react";

const services = [
  { id: "all", name: "All healthcare services", icon: "🏥" },
  { id: "family_planning", name: "Family Planning", icon: "💊" },
  { id: "immunisations", name: "Immunisations", icon: "💉" },
  { id: "hiv_prep_pep", name: "HIV PrEP & PEP", icon: "🛡️" },
  { id: "hpv_screening", name: "HPV Screening", icon: "❤️" },
];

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
  pharmacies: Pharmacy[];
};

export default function Home() {
  const [postal, setPostal] = useState("");
  const [service, setService] = useState("all");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [error, setError] = useState("");

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setError("");
    setResult(null);

    if (!/^\d{4}$/.test(postal)) {
      setError("Please enter a valid four-digit postal code.");
      return;
    }

    setBusy(true);

    try {
      const response = await fetch("/api/pharmacies", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          postal,
          service,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || "Unable to search for pharmacies."
        );
      }

      if (!Array.isArray(data.pharmacies)) {
        throw new Error("Invalid pharmacy directory response.");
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

  return (
    <>
      <header>
        <div className="brand">
          <span className="cross">+</span>
          PharmacyAppointments
          <small>SOUTH AFRICA</small>
        </div>
      </header>

      <main>
        <section className="hero">
          <span className="tag">
            COMMUNITY PHARMACY HEALTHCARE
          </span>

          <h1>Healthcare closer to home.</h1>

          <p>
            Find participating community pharmacies
            offering professional healthcare services
            near you.
          </p>

          <p>
            Search by postal code and discover
            pharmacies within a 5 km radius.
          </p>
        </section>

        <form onSubmit={search}>
          <h2>Find a pharmacy near you</h2>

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
                event.target.value.replace(/\D/g, "").slice(0, 4)
              )
            }
          />

          <fieldset disabled={busy}>
            <legend>Select a healthcare service</legend>

            <div className="services">
              {services.map((item) => (
                <label
                  key={item.id}
                  className={
                    "option " +
                    (service === item.id ? "selected" : "")
                  }
                >
                  <input
                    type="radio"
                    name="service"
                    value={item.id}
                    checked={service === item.id}
                    onChange={() => setService(item.id)}
                  />

                  <span>{item.icon} </span>
                  {item.name}
                </label>
              ))}
            </div>
          </fieldset>

          <button type="submit" disabled={busy}>
            {busy
              ? "Searching for pharmacies..."
              : "Find pharmacies within 5 km"}
          </button>

          <small>
            Distances are measured from the postal code
            centre in a straight line.
          </small>
        </form>

        <section aria-live="polite">
          {error && (
            <div className="notice" role="alert">
              {error}
            </div>
          )}

          {result && (
            <>
              <h2>Pharmacies near {result.postal}</h2>

              <p>
                {result.pharmacies.length} participating
                pharmacies found within 5 km.
              </p>

              {result.pharmacies.length === 0 && (
                <div className="notice">
                  No participating pharmacies were found
                  for your selected service and postal code.
                  Please try another search.
                </div>
              )}

              {result.pharmacies.map((pharmacy) => (
                <article key={pharmacy.id}>
                  <h3>{pharmacy.name}</h3>

                  <p>📍 {pharmacy.address}</p>

                  <strong>
                    {pharmacy.distance_km.toFixed(1)} km away
                  </strong>

                  <h4>Available healthcare services</h4>

                  <div className="services">
                    {pharmacy.services.map((id) => {
                      const item = services.find(
                        (entry) => entry.id === id
                      );

                      return (
                        <div className="option" key={id}>
                          {item?.icon} {item?.name || id}
                        </div>
                      );
                    })}
                  </div>

                  {pharmacy.phone && (
                    <p>
                      <a href={`tel:${pharmacy.phone}`}>
                        📞 Contact pharmacy
                      </a>
                    </p>
                  )}

                  <p>
                    <a
                      href={
                        "https://www.google.com/maps/search/?api=1&query=" +
                        encodeURIComponent(
                          pharmacy.name + " " + pharmacy.address
                        )
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      📍 Get directions
                    </a>
                  </p>

                  <button type="button" disabled>
                    Online booking — coming soon
                  </button>
                </article>
              ))}
            </>
          )}
        </section>

        <section>
          <h2>Our healthcare services</h2>

          <article>
            <h3>💊 Family Planning</h3>
            <p>
              Access contraceptive services, counselling
              and family planning support at participating
              community pharmacies.
            </p>
          </article>

          <article>
            <h3>💉 Immunisations</h3>
            <p>
              Find pharmacies offering vaccination
              services for children and adults.
            </p>
          </article>

          <article>
            <h3>🛡️ HIV Prevention</h3>
            <p>
              Access HIV testing, PrEP and PEP services
              through appropriately authorised healthcare
              professionals.
            </p>
          </article>

          <article>
            <h3>❤️ HPV Screening</h3>
            <p>
              Find participating pharmacies offering
              HPV screening and cervical cancer
              prevention services.
            </p>
          </article>
        </section>

        <section className="notice">
          <h3>Are you a community pharmacy?</h3>
          <p>
            Join our national pharmacy healthcare network
            and make your clinical services more accessible.
          </p>
          <small>Pharmacy registration is coming soon.</small>
        </section>
      </main>

      <footer>
        <strong>PharmacyAppointments South Africa</strong>

        <p>
          Connecting patients to community pharmacy
          healthcare services.
        </p>

        <small>
          © {new Date().getFullYear()} PharmacyAppointments.
          All rights reserved.
        </small>
      </footer>
    </>
  );
}
