import { NextResponse, type NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return process.env.NEXT_PUBLIC_BEELINE_DEVNET === "true"
      ? NextResponse.json({ error: "This action is unavailable in the Devnet demo." }, { status: 403 })
      : NextResponse.next();
  }
  return new NextResponse("Page not found.", { status: 404 });
}

export const config = {
  matcher: ["/api/swap/:path*", "/api/quote/:path*", "/api/funding/:path*", "/api/lending/:path*", "/demo/:path*", "/chat/:path*", "/attacks/:path*", "/monitor/:path*", "/pay/:path*", "/playground/:path*", "/receipt/:path*", "/vendor/:path*"],
};
