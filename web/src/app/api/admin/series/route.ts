import { NextResponse } from "next/server";
import { createClient as createServerClient } from "@/utils/supabase/server";
import { isMessagesAdmin } from "@/utils/supabase/admin";
import { createClient } from "@supabase/supabase-js";
import { guardedFetch } from "@/lib/live-write-guard";
import type { Database, SeriesInsert } from "@/types/database";
import { getErrorMessage } from "@/lib/utils";
import { logAdminAction } from "@/lib/server/logs";
import { refreshAllPublicPages } from "@/lib/server/revalidate";

function getAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (supabaseUrl && serviceRoleKey) {
    return createClient<Database>(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
      global: { fetch: guardedFetch },
    });
  }
  return null;
}

export async function GET() {
  try {
    const supabase = await createServerClient();
    const { data, error } = await supabase
      .from("series")
      .select("*")
      .order("name", { ascending: true });

    if (error) throw error;
    return NextResponse.json({ data });
  } catch (error) {
    return NextResponse.json({ error: getErrorMessage(error) }, { status: 500 });
  }
}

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

    const adminClient = getAdminClient() || authClient;
    const body = await req.json();
    const { name, thumbnail_url } = body;

    if (!name || typeof name !== "string" || !name.trim()) {
      return NextResponse.json({ error: "Series name is required" }, { status: 400 });
    }

    const trimmedName = name.trim();
    const trimmedThumbnail = thumbnail_url && typeof thumbnail_url === "string" && thumbnail_url.trim() ? thumbnail_url.trim() : null;

    // Try inserting with thumbnail_url first
    if (trimmedThumbnail) {
      const { data, error } = await adminClient
        .from("series")
        .upsert({ name: trimmedName, thumbnail_url: trimmedThumbnail }, { onConflict: "name" })
        .select()
        .single();

      if (!error) {
        await logAdminAction(user, "series.save", { type: "series", id: data?.id }, { name: trimmedName, thumbnail: Boolean(trimmedThumbnail) });
        refreshAllPublicPages();
        return NextResponse.json({ data });
      }
      console.warn("[SERIES API] Could not insert thumbnail_url, falling back to name only:", error.message);
    }

    // Fallback or default name-only insertion
    const { data: fallbackData, error: fallbackError } = await adminClient
      .from("series")
      .upsert({ name: trimmedName }, { onConflict: "name" })
      .select()
      .single();

    if (fallbackError) throw fallbackError;
    await logAdminAction(user, "series.save", { type: "series", id: fallbackData?.id }, { name: trimmedName });
    refreshAllPublicPages();
    return NextResponse.json({ data: fallbackData });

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

    const adminClient = getAdminClient() || authClient;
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

    const adminClient = getAdminClient() || authClient;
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
