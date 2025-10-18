import { NextRequest, NextResponse } from "next/server";
import { getHyperliquidRecentTrades } from "@/lib/hyperliquid";

export async function GET(request: NextRequest) {
  const symbol = request.nextUrl.searchParams.get("symbol");
  if (!symbol) {
    return NextResponse.json({ error: "Missing symbol" }, { status: 400 });
  }

  try {
    const trades = await getHyperliquidRecentTrades(symbol);
    return NextResponse.json(trades);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}
