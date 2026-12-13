import { NextResponse } from "next/server";

import { getBiometrics, updateBiometrics } from "@/lib/db";
import { normalizeBiometrics } from "@/lib/health";
import type { Biometrics } from "@/lib/types";

export async function GET() {
  return NextResponse.json(await getBiometrics());
}

/** Upserts by date, so re-saving a day replaces that morning's readings. */
export async function POST(request: Request) {
  const { draft, errors } = normalizeBiometrics(await request.json());
  if (errors.length > 0) {
    return NextResponse.json({ errors }, { status: 400 });
  }

  const now = new Date().toISOString();
  let record!: Biometrics;
  let created = false;
  const outcome = await updateBiometrics((records) => {
    const index = records.findIndex((item) => item.date === draft.date);
    created = index === -1;
    record = {
      ...draft,
      id: draft.date,
      createdAt: index === -1 ? now : records[index].createdAt,
      updatedAt: now,
    };
    const next = records.slice();
    if (index === -1) next.push(record);
    else next[index] = record;
    return { ok: true, value: next };
  });
  if (!outcome.ok) {
    return NextResponse.json(outcome.body, { status: outcome.status });
  }

  return NextResponse.json(record, { status: created ? 201 : 200 });
}
