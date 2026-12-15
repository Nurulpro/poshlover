/** Calls the API from the browser. Failures carry a message fit to show as is. */
export async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const upload = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      cache: "no-store",
      headers: body && !upload ? { "Content-Type": "application/json" } : undefined,
      body: upload ? body : body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Can't reach the shop. Check your connection and try again.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? "Something went wrong. Please try again.");
  return data as T;
}

export const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");
