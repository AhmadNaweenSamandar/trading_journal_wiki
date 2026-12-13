import { NextResponse } from "next/server";

import { getNotes, updateNotes } from "@/lib/db";
import type { Note } from "@/lib/types";

type Context = { params: Promise<{ slug: string }> };

export async function GET(_request: Request, { params }: Context) {
  const { slug } = await params;
  const note = (await getNotes()).find((item) => item.slug === slug);
  if (!note) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(note);
}

export async function PUT(request: Request, { params }: Context) {
  const { slug } = await params;
  const raw = (await request.json()) as Partial<Note>;

  let updated: Note | null = null;
  const outcome = await updateNotes((notes) => {
    const index = notes.findIndex((item) => item.slug === slug);
    if (index === -1) {
      return { ok: false, status: 404, body: { error: "Not found" } };
    }
    updated = {
      ...notes[index],
      title: (raw.title ?? notes[index].title).trim() || notes[index].title,
      category: (raw.category ?? notes[index].category).trim(),
      summary: raw.summary ?? notes[index].summary,
      body: raw.body ?? notes[index].body,
      tags: Array.isArray(raw.tags) ? raw.tags.filter(Boolean) : notes[index].tags,
      pinned: typeof raw.pinned === "boolean" ? raw.pinned : notes[index].pinned,
      updatedAt: new Date().toISOString(),
    };
    const next = notes.slice();
    next[index] = updated;
    return { ok: true, value: next };
  });
  if (!outcome.ok) {
    return NextResponse.json(outcome.body, { status: outcome.status });
  }

  return NextResponse.json(updated);
}

export async function DELETE(_request: Request, { params }: Context) {
  const { slug } = await params;
  const outcome = await updateNotes((notes) => {
    const remaining = notes.filter((item) => item.slug !== slug);
    if (remaining.length === notes.length) {
      return { ok: false, status: 404, body: { error: "Not found" } };
    }
    return { ok: true, value: remaining };
  });
  if (!outcome.ok) {
    return NextResponse.json(outcome.body, { status: outcome.status });
  }
  return NextResponse.json({ ok: true });
}
