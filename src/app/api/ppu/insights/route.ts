import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { checkRateLimit, getInsightsService } from "@/lib/portal-services";

export async function GET(request: NextRequest) {
  const limited = checkRateLimit(request);
  if (limited) return limited;

  const forceRefresh = request.nextUrl.searchParams.get("refresh") === "1";
  const result = await getInsightsService().getInsights({ forceRefresh });
  return NextResponse.json(result, {
    status: result.ok ? 200 : 503,
    headers: {
      "Cache-Control": forceRefresh
        ? "no-store"
        : "public, max-age=300, stale-while-revalidate=600",
    },
  });
}
