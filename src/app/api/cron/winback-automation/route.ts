import { NextResponse, type NextRequest } from "next/server";
import { runAutoWinBack } from "@/lib/data/winback-automation";

/**
 * Cron target for the opt-in automatic win-back feature (see
 * Tenant.autoWinBackEnabled, src/lib/data/winback-automation.ts). Same auth
 * rule as the other cron routes: refuses everything unless CRON_SECRET is
 * set and matches the Authorization header the scheduler sends.
 *
 * `?dry=1` reports who WOULD get an offer without creating coupons or
 * sending anything — handy for an owner to sanity-check their settings.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const dryRun = request.nextUrl.searchParams.get("dry") === "1";
  const result = await runAutoWinBack({ dryRun });
  return NextResponse.json({ ok: true, dryRun, ...result });
}
