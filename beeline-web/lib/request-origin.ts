const mainnetHost = "beeline-mainnet-test.onrender.com";
const mainnetOrigin = "https://usebeeline.xyz";

export function isBeelineRequest(request: Request) {
  const host = request.headers.get("host");
  const origin = request.headers.get("origin");
  if (!host || !origin) return false;
  if (origin === "https://" + host || origin === "http://" + host) return true;

  // Cloudflare preserves the browser Origin while Render receives its own Host.
  return host === mainnetHost && origin === mainnetOrigin;
}
