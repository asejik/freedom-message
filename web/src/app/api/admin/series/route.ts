import { NextResponse } from "next/server";
import { createClient as createServerClient } from "@/utils/supabase/server";
import { isMessagesAdmin } from "@/utils/supabase/admin";
import type { SeriesInsert } from "@/types/database";
import { getErrorMessage } from "@/lib/utils";
import { logAdminAction } from "@/lib/server/logs";
import { getServiceClient } from "@/lib/server/service-client";
import { refreshAllPublicPages } from "@/lib/server/revalidate";

export async function POST(req: Request) {
  try {
    const authClient = await createServerClient();
    const { data: { user }, error: authError } = await authClient.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isMessagesAdmin(user)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const adminClient = getServiceClient() || authClient;
    const body = await req.json();
    const { name, thumbnail_url } = body;

    if (!name || typeof name !== "string" || !name.trim()) {
      return NextResponse.json({ error: "Series name is required" }, { status: 400 });
    }

    const trimmedName = name.trim();
    const trimmedThumbnail = thumbnail_url && typeof thumbnail_url === "string" && thumbnail_url.trim() ? thumbnail_url.trim() : null;

    // Without a thumbnail, leave the column out so an existing series keeps its image
    const row: SeriesInsert = { name: trimmedName };
    if (trimmedThumbnail) row.thumbnail_url = trimmedThumbnail;

    const { data, error } = await adminClient
      .from("series")
      .upsert(row, { onConflict: "name" })
      .select()
      .single();

    if (error) throw error;
    await logAdminAction(user, "series.save", { type: "series", id: data?.id }, { name: trimmedName, thumbnail: Boolean(trimmedThumbnail) });
    refreshAllPublicPages();
    return NextResponse.json({ data });
  } catch (error) {
    return NextResponse.json({ error: getErrorMessage(error) }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const authClient = await createServerClient();
    const { data: { user }, error: authError } = await authClient.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isMessagesAdmin(user)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const adminClient = getServiceClient() || authClient;
    const body = await req.json();
    const { id, thumbnail_url, name } = body;

    if (!id) {
      return NextResponse.json({ error: "Series ID is required" }, { status: 400 });
    }

    const updatePayload: Partial<SeriesInsert> = {};
    if (thumbnail_url !== undefined) updatePayload.thumbnail_url = thumbnail_url ? thumbnail_url.trim() : null;
    if (name !== undefined) updatePayload.name = name.trim();

    const { data, error } = await adminClient
      .from("series")
      .update(updatePayload)
      .eq("id", id)
      .select()
      .single();

    if (error) throw error;
    await logAdminAction(user, "series.update", { type: "series", id }, { fields: Object.keys(updatePayload) });
    refreshAllPublicPages();
    return NextResponse.json({ data });
  } catch (error) {
    return NextResponse.json({ error: getErrorMessage(error) }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const authClient = await createServerClient();
    const { data: { user }, error: authError } = await authClient.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isMessagesAdmin(user)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const adminClient = getServiceClient() || authClient;
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: "Series ID is required" }, { status: 400 });
    }

    const { error } = await adminClient
      .from("series")
      .delete()
      .eq("id", id);

    if (error) throw error;
    await logAdminAction(user, "series.delete", { type: "series", id });
    refreshAllPublicPages();
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: getErrorMessage(error) }, { status: 500 });
  }
}
