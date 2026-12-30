export type Role = "CUSTOMER" | "SELLER" | "ADMIN";

export type User = {
  id: string;
  email: string;
  display_name: string;
  role_name: Role;
};

export type AddressFields = {
  recipient: string;
  line1: string;
  line2: string | null;
  city: string;
  region: string | null;
  postal_code: string;
  country_code: string;
};

export type Address = AddressFields & { id: string };

export type SellerProfile = {
  id: string;
  business_name: string;
  description: string;
  status: "pending" | "approved";
};

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Answers that `public/early.js` asked for before this script arrived. */
const early = (
  globalThis as { nexoraEarly?: Record<string, Promise<Response>> }
).nexoraEarly;

async function send(path: string, method: string, data?: object) {
  const waiting = method === "GET" && early?.[path];
  if (waiting) {
    delete early[path];
    const response = await waiting.catch(() => null);
    if (response) return response;
  }
  const multipart = data instanceof FormData;
  return fetch(`/api/v1${path}`, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      ...(data && !multipart && { "Content-Type": "application/json" }),
      "X-Nexora-Request": "1",
    },
    ...(data && { body: multipart ? data : JSON.stringify(data) }),
    signal: AbortSignal.timeout(
      path.includes("/intelligence/") ? 120000 : 15000,
    ),
  });
}

let refreshInFlight: Promise<Response> | undefined;
let sessionGeneration = 0;

function refreshSession() {
  refreshInFlight ??= send("/auth/refresh", "POST")
    .then((response) => {
      if (response.ok) sessionGeneration++;
      return response;
    })
    .finally(() => {
      refreshInFlight = undefined;
    });
  return refreshInFlight;
}

export async function api<T>(
  path: string,
  method = "GET",
  data?: object,
  retry = true,
): Promise<T> {
  const generation = sessionGeneration;
  let response = await send(path, method, data);
  if (response.status === 401 && retry) {
    if (generation !== sessionGeneration) {
      response = await send(path, method, data);
    } else {
      const refreshed = await refreshSession();
      response = refreshed.ok ? await send(path, method, data) : refreshed;
    }
  }
  if (!response.ok) {
    if (retry && response.status === 401) {
      window.dispatchEvent(new Event("nexora:session-expired"));
    }
    const body = await response.json().catch(() => null);
    throw new ApiError(
      response.status,
      body?.error?.message ?? "The request failed.",
    );
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

export async function endSession() {
  await refreshInFlight?.catch(() => undefined);
  await api<void>("/auth/logout", "POST", undefined, false);
}

export function errorMessage(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : "Nexora could not be reached. Try again.";
}
