import { NextResponse } from "next/server";
import { getHyperliquidMids } from "@/lib/hyperliquid";

export async function GET() {
  try {
    const data = await getHyperliquidMids();
    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}
