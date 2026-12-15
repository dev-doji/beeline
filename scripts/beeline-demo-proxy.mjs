const origin = "https://beeline-devnet.onrender.com";
const hosts = new Set(["demo.usebeeline.xyz", "beeline-demo.foniolabs.workers.dev"]);

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (!hosts.has(url.hostname)) return new Response("Unknown host", { status: 404 });
    if (url.protocol === "http:") {
      url.protocol = "https:";
      return Response.redirect(url.href, 308);
    }
    const headers = new Headers(request.headers);
    const suppliedOrigin = headers.get("origin");
    if (suppliedOrigin && suppliedOrigin !== url.origin) {
      return new Response("Invalid origin", { status: 403 });
    }
    if (suppliedOrigin) headers.set("origin", origin);
    headers.delete("host");
    headers.delete("x-forwarded-host");
    headers.delete("x-forwarded-proto");
    const target = new URL(origin);
    target.pathname = url.pathname;
    target.search = url.search;
    return fetch(target, { method: request.method, headers, body: request.body, redirect: "manual" });
  },
};
