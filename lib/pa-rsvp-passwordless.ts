import { createHmac, timingSafeEqual } from "node:crypto";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VERSION = "v2";

type Token = {
  id: string;
  expires: number;
  signature: string;
};

function secret() {
  const key = process.env.PA_RSVP_SECRET || "";

  if (Buffer.byteLength(key) < 32) {
    throw new Error("RSVP secret unavailable.");
  }

  return key;
}

function signature(
  id: string,
  expires: number,
  email: string,
  appointment: string
) {
  const requestedAt = new Date(
    appointment
  ).toISOString();

  const message = JSON.stringify([
    "pharmacy-appointments-passwordless-v2",
    id.toLowerCase(),
    expires,
    email.trim().toLowerCase(),
    requestedAt,
  ]);

  return createHmac("sha256", secret())
    .update(message)
    .digest("hex");
}

export function issueRsvp(
  id: string,
  appointment: string,
  email: string
) {
  const expires = Math.floor(
    new Date(appointment).getTime() / 1000
  );

  if (
    !UUID.test(id) ||
    !Number.isSafeInteger(expires) ||
    expires <= Math.floor(Date.now() / 1000) ||
    !email.trim()
  ) {
    throw new Error("Invalid RSVP appointment.");
  }

  return [
    VERSION,
    id.toLowerCase(),
    expires,
    signature(id, expires, email, appointment),
  ].join(".");
}

export function parseRsvp(
  value: unknown
): Token | null {
  if (
    typeof value !== "string" ||
    value.length > 160
  ) {
    return null;
  }

  const parts = value.split(".");

  if (parts.length !== 4) {
    return null;
  }

  const [version, id, expiration, sig] = parts;

  if (
    version !== VERSION ||
    !UUID.test(id) ||
    !/^\d{1,12}$/.test(expiration) ||
    !/^[0-9a-f]{64}$/.test(sig)
  ) {
    return null;
  }

  const expires = Number(expiration);

  if (
    !Number.isSafeInteger(expires) ||
    expires <= Math.floor(Date.now() / 1000)
  ) {
    return null;
  }

  return {
    id: id.toLowerCase(),
    expires,
    signature: sig,
  };
}

export function verifyRsvp(
  token: Token,
  email: string,
  appointment: string
): boolean {
  try {
    const expires = Math.floor(
      new Date(appointment).getTime() / 1000
    );

    if (
      token.expires !== expires ||
      token.expires <= Math.floor(Date.now() / 1000)
    ) {
      return false;
    }

    const expected = Buffer.from(
      signature(
        token.id,
        token.expires,
        email,
        appointment
      ),
      "hex"
    );

    const received = Buffer.from(
      token.signature,
      "hex"
    );

    return (
      received.length === expected.length &&
      timingSafeEqual(received, expected)
    );
  } catch {
    return false;
  }
}
