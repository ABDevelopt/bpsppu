import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  checkRateLimit,
  getBpsClient,
  isValidVarId,
} from "@/lib/portal-services";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ varId: string }> }
) {
  const limited = checkRateLimit(request);
  if (limited) return limited;

  const { varId: rawVarId } = await context.params;
  const varId = String(rawVarId || "").trim();
  if (!isValidVarId(varId)) {
    return NextResponse.json(
      {
        ok: false,
        reason: "invalid_var_id",
        message: "Kode variabel indikator harus berupa angka.",
      },
      { status: 400 }
    );
  }

  const result = await getBpsClient().getTrend(varId);
  const status = !result.ok && result.reason === "upstream_error" ? 502 : 200;
  return NextResponse.json(result, {
    status,
    headers: {
      "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
    },
  });
}
