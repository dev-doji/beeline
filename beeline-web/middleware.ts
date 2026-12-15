import { NextResponse } from "next/server";

export function middleware() {
  return new NextResponse("Page not found.", { status: 404 });
}

export const config = {
  matcher: ["/demo/:path*", "/chat/:path*", "/attacks/:path*", "/monitor/:path*", "/pay/:path*", "/playground/:path*", "/receipt/:path*", "/vendor/:path*"],
};
