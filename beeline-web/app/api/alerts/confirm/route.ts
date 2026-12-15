import { createHash } from "node:crypto";
import { run } from "@/lib/alert-db";

export function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") || "";
  if (!/^[a-f0-9]{64}$/.test(token)) return new Response("Invalid verification link.", { status: 400 });
  const digest = createHash("sha256").update(token).digest("hex");
  const result = run("UPDATE channels SET email=pending_email,pending_email=NULL,verification=NULL,verify_until=NULL WHERE verification=? AND verify_until>=?", digest, Date.now());
  return new Response(result.changes ? "Email confirmed. Return to Beeline to monitor alerts." : "This verification link has expired or was already used.", {
    status: result.changes ? 200 : 400, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}
