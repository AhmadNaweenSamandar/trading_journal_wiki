import { NextResponse } from "next/server";

import { getSettings, getTrades, nextSeq, updateTrades } from "@/lib/db";
import { normalizeTrade } from "@/lib/validate";
import type { Trade } from "@/lib/types";

export async function GET() {
  return NextResponse.json(await getTrades());
}

/** Clears the whole journal. Guarded by a confirmation in the settings UI. */
export async function DELETE() {
  const outcome = await updateTrades(() => ({ ok: true, value: [] }));
  if (!outcome.ok) {
    return NextResponse.json(outcome.body, { status: outcome.status });
  }
  return NextResponse.json({ ok: true });
}

export async function POST(request: Request) {
  const settings = await getSettings();
  const payload = await request.json();
  const now = new Date().toISOString();

  // A bulk payload comes from the spreadsheet importer.
  if (Array.isArray(payload)) {
    let created: Trade[] = [];
    let errors: string[] = [];
    const outcome = await updateTrades((trades) => {
      created = [];
      errors = [];
      let seq = nextSeq(trades);

      payload.forEach((entry, index) => {
        const { draft, errors: rowErrors } = normalizeTrade(entry, settings, {
          imported: true,
        });
        if (rowErrors.length > 0) {
          errors.push(`Row ${index + 1}: ${rowErrors.join(" ")}`);
          return;
        }
        created.push({
          ...draft,
          id: String(seq),
          seq,
          createdAt: now,
          updatedAt: now,
        });
        seq += 1;
      });

      if (created.length === 0) {
        return {
          ok: false,
          status: 400,
          body: { errors: errors.length ? errors : ["Nothing to import."] },
        };
      }
      return { ok: true, value: [...trades, ...created] };
    });

    if (!outcome.ok) {
      return NextResponse.json(outcome.body, { status: outcome.status });
    }
    return NextResponse.json(
      { imported: created.length, skipped: errors.length, errors },
      { status: 201 },
    );
  }

  const { draft, errors } = normalizeTrade(payload, settings);
  if (errors.length > 0) {
    return NextResponse.json({ errors }, { status: 400 });
  }

  let trade!: Trade;
  const outcome = await updateTrades((trades) => {
    const seq = nextSeq(trades);
    trade = {
      ...draft,
      id: String(seq),
      seq,
      createdAt: now,
      updatedAt: now,
    };
    return { ok: true, value: [...trades, trade] };
  });
  if (!outcome.ok) {
    return NextResponse.json(outcome.body, { status: outcome.status });
  }

  return NextResponse.json(trade, { status: 201 });
}
