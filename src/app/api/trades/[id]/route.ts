import { NextResponse } from "next/server";

import { getSettings, getTrades, updateTrades } from "@/lib/db";
import type { Trade } from "@/lib/types";
import { normalizeTrade } from "@/lib/validate";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  const { id } = await params;
  const trade = (await getTrades()).find((item) => item.id === id);
  if (!trade) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(trade);
}

export async function PUT(request: Request, { params }: Context) {
  const { id } = await params;
  const settings = await getSettings();
  const { draft, errors } = normalizeTrade(await request.json(), settings);
  if (errors.length > 0) {
    return NextResponse.json({ errors }, { status: 400 });
  }

  let updated: Trade | null = null;
  const outcome = await updateTrades((trades) => {
    const index = trades.findIndex((item) => item.id === id);
    if (index === -1) {
      return { ok: false, status: 404, body: { error: "Not found" } };
    }
    updated = {
      ...draft,
      id,
      seq: trades[index].seq,
      createdAt: trades[index].createdAt,
      updatedAt: new Date().toISOString(),
    };
    const next = trades.slice();
    next[index] = updated;
    return { ok: true, value: next };
  });
  if (!outcome.ok) {
    return NextResponse.json(outcome.body, { status: outcome.status });
  }

  return NextResponse.json(updated);
}

export async function DELETE(_request: Request, { params }: Context) {
  const { id } = await params;
  const outcome = await updateTrades((trades) => {
    const remaining = trades.filter((item) => item.id !== id);
    if (remaining.length === trades.length) {
      return { ok: false, status: 404, body: { error: "Not found" } };
    }
    return { ok: true, value: remaining };
  });
  if (!outcome.ok) {
    return NextResponse.json(outcome.body, { status: outcome.status });
  }
  return NextResponse.json({ ok: true });
}
