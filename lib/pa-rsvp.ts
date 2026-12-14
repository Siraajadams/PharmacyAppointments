
import { createHmac, timingSafeEqual } from "node:crypto";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const key = () => {
  const value = process.env.PA_RSVP_SECRET || "";

  if (value.length < 32) {
    throw new Error("RSVP configuration incomplete.");
  }

  return value;
};

function signature(
  id: string,
  exp: number,
  email: string,
  requestedAt: string
) {
  return createHmac("sha256", key())
    .update(
      JSON.stringify([
        "pa-rsvp-v1",
        id,
        exp,
        email.trim().toLowerCase(),
        new Date(requestedAt).toISOString()
      ])
    )
    .digest("hex");
}

export function issueRsvp(
  id: string,
  requestedAt: string,
  email: string
) {
  const exp = Math.floor(
    new Date(requestedAt).getTime() / 1000
  );

  if (
    !UUID.test(id) ||
    !Number.isSafeInteger(exp) ||
    exp <= Date.now() / 1000
  ) {
    throw new Error("Appointment has expired.");
  }

  return `${id}.${exp}.${signature(
    id,
    exp,
    email,
    requestedAt
  )}`;
}

export function parseRsvp(token: unknown) {
  if (
    typeof token !== "string" ||
    token.length > 140
  ) {
    return null;
  }

  const parts = token.split(".");

  if (
    parts.length !== 3 ||
    !UUID.test(parts[0]) ||
    !/^\d{1,12}$/.test(parts[1]) ||
    !/^[0-9a-f]{64}$/.test(parts[2])
  ) {
    return null;
  }

  const exp = Number(parts[1]);

  if (
    !Number.isSafeInteger(exp) ||
    exp <= Date.now() / 1000
  ) {
    return null;
  }

  return {
    id: parts[0],
    exp,
    sig: parts[2]
  };
}

export function verifyRsvp(
  parsed: NonNullable<ReturnType<typeof parseRsvp>>,
  email: string,
  requestedAt: string
) {
  if (
    parsed.exp !==
    Math.floor(new Date(requestedAt).getTime() / 1000)
  ) {
    return false;
  }

  return timingSafeEqual(
    Buffer.from(parsed.sig, "hex"),
    Buffer.from(
      signature(
        parsed.id,
        parsed.exp,
        email,
        requestedAt
      ),
      "hex"
    )
  );
}
