// Passes weather requests to Open-Meteo. It never sees the TomTom key.
const FORECAST = "https://api.open-meteo.com/v1/forecast";

async function sameSecret(given, wanted) {
  const hash = (s) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  const [a, b] = await Promise.all([hash(given), hash(wanted)]);
  return crypto.subtle.timingSafeEqual(a, b);
}

export default {
  async fetch(request, env) {
    if (!env.WORKER_SECRET) return new Response("Not set up", { status: 500 });
    if (!(await sameSecret(request.headers.get("X-Worker-Secret") ?? "", env.WORKER_SECRET)))
      return new Response("Not allowed", { status: 403 });
    const url = new URL(request.url);
    if (request.method !== "GET" || url.pathname !== "/v1/forecast")
      return new Response("Not found", { status: 404 });
    // A new request, so our secret header is not sent on. The reply is passed back unread.
    return fetch(FORECAST + url.search);
  },
};
