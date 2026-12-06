
"use client";

import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { createClient } from "@supabase/supabase-js";
import type { Session } from "@supabase/supabase-js";

const SERVICES = [
  { id: "family_planning", label: "Family Planning & Contraception" },
  { id: "immunisations", label: "Vaccination & Immunisation" },
  { id: "hiv_prep_pep", label: "HIV PrEP & PEP" },
  { id: "hpv_screening", label: "HPV Screening" },
];

type Pharmacy = {
  id: string;
  name: string;
  address: string;
  suburb: string;
  city: string;
  province: string;
  postal_code: string;
  phone: string | null;
  latitude: number | null;
  longitude: number | null;
  services: string[];
  active: boolean;
  services_verified: boolean;
};

function emptyPharmacy(): Pharmacy {
  return {
    id: "PA-" + crypto.randomUUID(),
    name: "",
    address: "",
    suburb: "",
    city: "",
    province: "Western Cape",
    postal_code: "",
    phone: "",
    latitude: null,
    longitude: null,
    services: [],
    active: false,
    services_verified: false,
  };
}

function hasGPS(p: Pharmacy) {
  return (
    p.latitude !== null &&
    p.longitude !== null &&
    Number.isFinite(p.latitude) &&
    Number.isFinite(p.longitude) &&
    Math.abs(p.latitude) <= 90 &&
    Math.abs(p.longitude) <= 180 &&
    !(p.latitude === 0 && p.longitude === 0)
  );
}

function ready(p: Pharmacy) {
  return (
    p.active &&
    p.services_verified &&
    Boolean(p.name.trim()) &&
    Boolean(p.address.trim()) &&
    hasGPS(p) &&
    p.services.length > 0
  );
}

export default function AdminPage() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) {
    return (
      <main style={{ padding: 32 }}>
        Supabase environment variables are missing.
      </main>
    );
  }

  return <AdminPortal url={url} publicKey={key} />;
}

function AdminPortal({
  url,
  publicKey,
}: {
  url: string;
  publicKey: string;
}) {
  const supabase = useMemo(
    () => createClient(url, publicKey),
    [url, publicKey]
  );

  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [admin, setAdmin] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState("");

  const [pharmacies, setPharmacies] = useState<Pharmacy[]>([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [service, setService] = useState("all");
  const [province, setProvince] = useState("all");

  const [draft, setDraft] = useState<Pharmacy | null>(null);
  const [isNew, setIsNew] = useState(false);

  useEffect(() => {
    const { data: listener } =
      supabase.auth.onAuthStateChange((_event, current) => {
        setSession(current);
        setAuthLoading(false);
      });

    return () => listener.subscription.unsubscribe();
  }, [supabase]);

  const userId = session?.user.id;

  useEffect(() => {
    let cancelled = false;

    setAdmin(false);
    setPharmacies([]);
    setDraft(null);

    if (!userId) {
      setLoading(false);
      return;
    }

    async function initialise() {
      setLoading(true);

      try {
        const { data, error } = await supabase
          .from("pa_admins")
          .select("active")
          .eq("user_id", userId)
          .eq("active", true)
          .maybeSingle();

        if (error) throw error;

        if (!data || cancelled) return;

        const rows = await fetchDirectory();

        if (!cancelled) {
          setPharmacies(rows);
          setAdmin(true);
        }
      } catch (error) {
        if (!cancelled) {
          setMessage(
            error instanceof Error
              ? error.message
              : "Unable to load administrator access."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void initialise();

    return () => {
      cancelled = true;
    };
  }, [userId, supabase]);

  async function fetchDirectory() {
    const rows: Pharmacy[] = [];

    for (let start = 0; ; start += 500) {
      const { data, error } = await supabase
        .from("pa_pharmacies")
        .select("*")
        .order("name")
        .order("id")
        .range(start, start + 499);

      if (error) throw new Error(error.message);

      const page = (data || []) as Pharmacy[];
      rows.push(...page);

      if (page.length < 500) break;
    }

    return rows;
  }

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setMessage("");
    setSaving(true);

    try {
      const { error } =
        await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

      if (error) throw new Error(error.message);

      setPassword("");
      setShowPassword(false);
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Login unsuccessful."
      );
    } finally {
      setSaving(false);
    }
  }

  async function logout() {
    const { error } = await supabase.auth.signOut();

    if (error) {
      setMessage(error.message);
      return;
    }

    setAdmin(false);
    setDraft(null);
    setMessage("");
  }

  function changeField<K extends keyof Pharmacy>(
    field: K,
    value: Pharmacy[K]
  ) {
    setDraft(current =>
      current ? { ...current, [field]: value } : null
    );
  }

  function toggleService(id: string) {
    setDraft(current => {
      if (!current) return null;

      const services = current.services.includes(id)
        ? current.services.filter(item => item !== id)
        : [...current.services, id];

      return {
        ...current,
        services,
        services_verified: false,
      };
    });
  }

  function openPharmacy(pharmacy: Pharmacy) {
    setDraft({
      ...pharmacy,
      services: [...pharmacy.services],
    });

    setIsNew(false);
    setMessage("");
  }

  function addPharmacy() {
    setDraft(emptyPharmacy());
    setIsNew(true);
    setMessage("");
  }

  async function savePharmacy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!draft || !admin) return;

    const record: Pharmacy = {
      ...draft,
      name: draft.name.trim(),
      address: draft.address.trim(),
      postal_code: draft.postal_code.trim(),
      phone: draft.phone?.trim() || null,
    };

    if (!record.name) {
      setMessage("Enter the pharmacy name.");
      return;
    }

    if (
      record.postal_code &&
      !/^\d{4}$/.test(record.postal_code)
    ) {
      setMessage("Enter a four-digit postal code.");
      return;
    }

    if (record.active && !ready(record)) {
      setMessage(
        "Before activation, complete the address, GPS coordinates, healthcare services and service verification."
      );
      return;
    }

    setSaving(true);
    setMessage("");

    try {
      const payload = {
        id: record.id,
        name: record.name,
        address: record.address,
        suburb: record.suburb,
        city: record.city,
        province: record.province,
        postal_code: record.postal_code,
        phone: record.phone,
        latitude: record.latitude,
        longitude: record.longitude,
        services: record.services,
        active: record.active,
        services_verified: record.services_verified,
      };

      const result = isNew
        ? await supabase
            .from("pa_pharmacies")
            .insert(payload)
            .select("id")
            .single()
        : await supabase
            .from("pa_pharmacies")
            .update(payload)
            .eq("id", record.id)
            .select("id")
            .single();

      if (result.error) {
        throw new Error(result.error.message);
      }

      setPharmacies(await fetchDirectory());
      setDraft(null);
      setMessage("Pharmacy saved successfully.");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to save pharmacy."
      );
    } finally {
      setSaving(false);
    }
  }

  const filtered = pharmacies.filter(p => {
    const text = [
      p.name,
      p.suburb,
      p.city,
      p.postal_code,
    ].join(" ").toLowerCase();

    return (
      text.includes(search.toLowerCase()) &&
      (
        status === "all" ||
        (status === "active" && p.active) ||
        (status === "inactive" && !p.active) ||
        (status === "missing_gps" && !hasGPS(p)) ||
        (status === "unverified" && !p.services_verified)
      ) &&
      (service === "all" || p.services.includes(service)) &&
      (province === "all" || p.province === province)
    );
  });

  if (authLoading) {
    return <main style={{ padding: 32 }}>Loading...</main>;
  }

  if (!session) {
    return (
      <main style={styles.page}>
        <form onSubmit={login} style={styles.login}>
          <h1 style={{ color: "#14675e" }}>
            PharmacyAppointments
          </h1>

          <h2>Super Admin Login</h2>
          <p>Authorised administrators only.</p>

          <label>Email address</label>
          <input
            style={styles.input}
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={e => setEmail(e.target.value)}
          />

          <label htmlFor="admin-password">Password</label>
          <div style={{ position: "relative" }}>
            <input
              id="admin-password"
              style={{ ...styles.input, paddingRight: 80 }}
              type={showPassword ? "text" : "password"}
              required
              autoComplete="current-password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="Enter your password"
            />
            <button
              type="button"
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              onClick={() => setShowPassword(previous => !previous)}
              style={{
                position: "absolute",
                right: 12,
                top: "50%",
                transform: "translateY(-50%)",
                background: "transparent",
                border: "none",
                color: "#14675e",
                cursor: "pointer",
                fontWeight: 600,
              }}
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>

          <button style={styles.primary} disabled={saving}>
            {saving ? "Signing in..." : "Login"}
          </button>

          {message && <p role="alert">{message}</p>}

          <a href="/">Return to public website</a>
        </form>
      </main>
    );
  }

  if (loading) {
    return <main style={{ padding: 32 }}>Loading directory...</main>;
  }

  if (!admin) {
    return (
      <main style={styles.page}>
        <section style={styles.panel}>
          <h2>Administrator access unavailable</h2>
          <p>
            Your account must be approved as a Super Admin.
          </p>
          {message && <p role="alert">{message}</p>}

          <button style={styles.primary} onClick={logout}>
            Sign out
          </button>
        </section>
      </main>
    );
  }

  return (
    <main style={styles.page}>

      <header style={styles.header}>
        <div>
          <h1>PharmacyAppointments</h1>
          <p>SOUTH AFRICA · SUPER ADMIN</p>
        </div>

        <button style={styles.secondary} onClick={logout}>
          Logout
        </button>
      </header>

      <h2>Pharmacy Management Dashboard</h2>

      <section style={styles.grid}>
        {[
          ["Registered pharmacies", pharmacies.length],
          ["Active pharmacies", pharmacies.filter(p => p.active).length],
          ["Inactive pharmacies", pharmacies.filter(p => !p.active).length],
          ["Missing GPS", pharmacies.filter(p => !hasGPS(p)).length],
          ["Ready to publish", pharmacies.filter(ready).length],
          ["Healthcare services", SERVICES.length],
        ].map(([label, total]) => (
          <article key={label} style={styles.panel}>
            <div>{label}</div>
            <h2 style={{ color: "#14675e", fontSize: 32 }}>
              {total}
            </h2>
          </article>
        ))}
      </section>

      <section style={styles.panel}>
        <h2>Healthcare Service Coverage</h2>

        <div style={styles.grid}>
          {SERVICES.map(item => (
            <article key={item.id} style={styles.stat}>
              <strong>{item.label}</strong>
              <h2>
                {pharmacies.filter(p =>
                  ready(p) && p.services.includes(item.id)
                ).length}
              </h2>
              <small>Verified, publishable pharmacies</small>
            </article>
          ))}
        </div>
      </section>

      <section style={styles.panel}>
        <h2>Manage Pharmacies</h2>

        <button style={styles.primary} onClick={addPharmacy}>
          + Register New Pharmacy
        </button>

        <div style={styles.grid}>
          <input
            style={styles.input}
            placeholder="Search pharmacy or postal code"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />

          <select
            style={styles.input}
            value={status}
            onChange={e => setStatus(e.target.value)}
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="missing_gps">Missing GPS</option>
            <option value="unverified">Unverified services</option>
          </select>

          <select
            style={styles.input}
            value={province}
            onChange={e => setProvince(e.target.value)}
          >
            <option value="all">All provinces</option>
            {PROVINCES.map(p => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>

          <select
            style={styles.input}
            value={service}
            onChange={e => setService(e.target.value)}
          >
            <option value="all">All healthcare services</option>
            {SERVICES.map(s => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        <p>{filtered.length} pharmacies found</p>

        {message && (
          <p role="status" style={styles.notice}>{message}</p>
        )}

        <div style={{ overflowX: "auto" }}>
          <table style={styles.table}>
            <thead>
              <tr>
                {[
                  "Pharmacy",
                  "Suburb",
                  "Postal code",
                  "GPS",
                  "Services",
                  "Status",
                  "Action",
                ].map(item => (
                  <th key={item} style={styles.cell}>{item}</th>
                ))}
              </tr>
            </thead>

            <tbody>
              {filtered.map(p => (
                <tr key={p.id}>
                  <td style={styles.cell}>
                    <strong>{p.name}</strong>
                    <br />
                    <small>{p.id}</small>
                  </td>
                  <td style={styles.cell}>{p.suburb}</td>
                  <td style={styles.cell}>{p.postal_code}</td>
                  <td style={styles.cell}>
                    {hasGPS(p) ? "Available" : "Missing"}
                  </td>
                  <td style={styles.cell}>{p.services.length}</td>
                  <td style={styles.cell}>
                    {ready(p)
                      ? "Ready"
                      : p.active
                      ? "Needs verification"
                      : "Inactive"}
                  </td>
                  <td style={styles.cell}>
                    <button
                      style={styles.secondary}
                      onClick={() => openPharmacy(p)}
                    >
                      Edit Pharmacy
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {draft && (
        <section style={styles.overlay}>
          <form
            onSubmit={savePharmacy}
            style={styles.editor}
          >
            <h2>
              {isNew ? "Register Pharmacy" : "Edit Pharmacy"}
            </h2>

            <div style={styles.grid}>
              {(
                [
                  ["name", "Pharmacy name"],
                  ["address", "Street address"],
                  ["suburb", "Suburb"],
                  ["city", "City"],
                  ["postal_code", "Postal code"],
                  ["phone", "Telephone"],
                ] as const
              ).map(([field, label]) => (
                <label key={field}>
                  {label}
                  <input
                    style={styles.input}
                    value={draft[field] || ""}
                    onChange={e =>
                      changeField(field, e.target.value)
                    }
                    required={field === "name"}
                  />
                </label>
              ))}

              <label>
                Province
                <select
                  style={styles.input}
                  value={draft.province}
                  onChange={e =>
                    changeField("province", e.target.value)
                  }
                >
                  <option value="">Select province</option>
                  {PROVINCES.map(p => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </label>

              <label>
                Latitude
                <input
                  style={styles.input}
                  type="number"
                  step="any"
                  min="-90"
                  max="90"
                  value={draft.latitude ?? ""}
                  onChange={e =>
                    changeField(
                      "latitude",
                      e.target.value === ""
                        ? null
                        : Number(e.target.value)
                    )
                  }
                />
              </label>

              <label>
                Longitude
                <input
                  style={styles.input}
                  type="number"
                  step="any"
                  min="-180"
                  max="180"
                  value={draft.longitude ?? ""}
                  onChange={e =>
                    changeField(
                      "longitude",
                      e.target.value === ""
                        ? null
                        : Number(e.target.value)
                    )
                  }
                />
              </label>
            </div>

            <h3>Available Healthcare Services</h3>

            {SERVICES.map(item => (
              <label key={item.id} style={styles.check}>
                <input
                  type="checkbox"
                  checked={draft.services.includes(item.id)}
                  onChange={() => toggleService(item.id)}
                />
                {item.label}
              </label>
            ))}

            <h3>Pharmacy Activation</h3>

            <label style={styles.check}>
              <input
                type="checkbox"
                checked={draft.services_verified}
                onChange={e =>
                  changeField(
                    "services_verified",
                    e.target.checked
                  )
                }
              />
              I have verified the selected healthcare services.
            </label>

            <label style={styles.check}>
              <input
                type="checkbox"
                checked={draft.active}
                onChange={e =>
                  changeField("active", e.target.checked)
                }
              />
              Activate pharmacy on public website
            </label>

            {message && (
              <p role="alert" style={styles.notice}>{message}</p>
            )}

            <div style={{ display: "flex", gap: 12 }}>
              <button
                type="submit"
                style={styles.primary}
                disabled={saving}
              >
                {saving ? "Saving..." : "Save Pharmacy"}
              </button>

              <button
                type="button"
                style={styles.secondary}
                disabled={saving}
                onClick={() => {
                  setDraft(null);
                  setMessage("");
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      <footer style={{ padding: 20, textAlign: "center" }}>
        <a href="/">Return to public website</a>
      </footer>
    </main>
  );
}

const PROVINCES = [
  "Eastern Cape",
  "Free State",
  "Gauteng",
  "KwaZulu-Natal",
  "Limpopo",
  "Mpumalanga",
  "Northern Cape",
  "North West",
  "Western Cape",
];

const styles = {
  page: {
    minHeight: "100vh",
    background: "#f4f7f7",
    color: "#173331",
    padding: "24px",
    fontFamily: "Arial, sans-serif",
  },
  header: {
    display: "flex",
    justifyContent: "space-between" as const,
    alignItems: "center" as const,
    flexWrap: "wrap" as const,
    background: "#14675e",
    color: "white",
    padding: 24,
    borderRadius: 12,
    marginBottom: 24,
  },
  grid: {
    display: "grid",
    gridTemplateColumns:
      "repeat(auto-fit, minmax(min(100%, 190px), 1fr))",
    gap: 16,
    margin: "16px 0",
  },
  panel: {
    background: "#ffffff",
    padding: 20,
    border: "1px solid #dce7e3",
    borderRadius: 12,
    marginBottom: 16,
  },
  stat: {
    background: "#edf7f3",
    padding: 16,
    borderRadius: 8,
  },
  login: {
    display: "grid",
    gap: 16,
    maxWidth: 440,
    margin: "60px auto",
    padding: 30,
    background: "white",
    borderRadius: 16,
    border: "1px solid #dce7e3",
  },
  input: {
    display: "block",
    width: "100%",
    boxSizing: "border-box" as const,
    background: "#ffffff",
    color: "#173331",
    padding: 12,
    border: "1px solid #cbd8d4",
    borderRadius: 8,
    marginTop: 6,
    fontSize: 14,
  },
  primary: {
    background: "#14675e",
    color: "white",
    padding: "12px 20px",
    border: "none",
    borderRadius: 8,
    fontWeight: 600,
    cursor: "pointer",
  },
  secondary: {
    background: "#eaf4f1",
    color: "#14675e",
    padding: "10px 16px",
    border: "1px solid #cbd8d4",
    borderRadius: 8,
    cursor: "pointer",
  },
  table: {
    borderCollapse: "collapse" as const,
    width: "100%",
    minWidth: 720,
  },
  cell: {
    borderBottom: "1px solid #dce7e3",
    padding: 14,
    textAlign: "left" as const,
  },
  notice: {
    background: "#edf7f3",
    padding: 12,
    borderRadius: 8,
  },
  check: {
    display: "flex",
    alignItems: "center" as const,
    gap: 10,
    padding: 12,
    background: "#edf7f3",
    borderRadius: 8,
    marginBottom: 8,
  },
  overlay: {
    position: "fixed" as const,
    inset: 0,
    background: "rgba(0,0,0,0.45)",
    overflowY: "auto" as const,
    zIndex: 1000,
    padding: 16,
  },
  editor: {
    maxWidth: 850,
    background: "white",
    padding: 24,
    borderRadius: 16,
    margin: "20px auto",
  },
};
