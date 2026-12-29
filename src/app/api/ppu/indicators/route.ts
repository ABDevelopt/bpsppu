import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { checkRateLimit, getBpsClient } from "@/lib/portal-services";

export async function GET(request: NextRequest) {
  const limited = checkRateLimit(request);
  if (limited) return limited;

  const result = await getBpsClient().getIndicators();
  const status = !result.ok && result.reason === "upstream_error" ? 502 : 200;
  return NextResponse.json(result, {
    status,
    headers: {
      "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
    },
  });
}
