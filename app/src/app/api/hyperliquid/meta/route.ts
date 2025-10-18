import { NextResponse } from "next/server";
import { getHyperliquidMeta } from "@/lib/hyperliquid";

export async function GET() {
  try {
    const data = await getHyperliquidMeta();
    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}
