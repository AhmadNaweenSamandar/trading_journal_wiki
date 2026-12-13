import { NextResponse } from "next/server";

import { getPremarkets, updatePremarkets } from "@/lib/db";
import { normalizePremarket } from "@/lib/premarket";
import type { Premarket } from "@/lib/types";

export async function GET() {
  return NextResponse.json(await getPremarkets());
}

/** Creates a new plan. A date that already has a plan is rejected. */
export async function POST(request: Request) {
  const { draft, errors } = normalizePremarket(await request.json());
  if (errors.length > 0) {
    return NextResponse.json({ errors }, { status: 400 });
  }

  const now = new Date().toISOString();
  let record!: Premarket;
  const outcome = await updatePremarkets((records) => {
    if (records.some((item) => item.date === draft.date)) {
      return {
        ok: false,
        status: 409,
        body: { errors: ["A plan for this date is already recorded."] },
      };
    }
    record = {
      ...draft,
      id: draft.date,
      createdAt: now,
      updatedAt: now,
    };
    return { ok: true, value: [...records, record] };
  });
  if (!outcome.ok) {
    return NextResponse.json(outcome.body, { status: outcome.status });
  }

  return NextResponse.json(record, { status: 201 });
}
