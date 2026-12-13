import { NextResponse } from "next/server";

import { getPremarket, updatePremarkets } from "@/lib/db";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ date: string }> },
) {
  const { date } = await params;
  const record = await getPremarket(date);
  if (!record) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json(record);
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ date: string }> },
) {
  const { date } = await params;
  const outcome = await updatePremarkets((records) => {
    const remaining = records.filter((record) => record.date !== date);
    if (remaining.length === records.length) {
      return { ok: false, status: 404, body: { error: "Not found" } };
    }
    return { ok: true, value: remaining };
  });
  if (!outcome.ok) {
    return NextResponse.json(outcome.body, { status: outcome.status });
  }
  return NextResponse.json({ ok: true });
}
