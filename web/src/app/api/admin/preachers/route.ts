import { NextResponse } from "next/server";
import { createClient as createServerClient } from "@/utils/supabase/server";
import { isMessagesAdmin } from "@/utils/supabase/admin";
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
    const { name } = body;

    if (!name || typeof name !== "string" || !name.trim()) {
      return NextResponse.json({ error: "Preacher name is required" }, { status: 400 });
    }

    const trimmedName = name.trim();

    // Check if preacher already exists (case-insensitive)
    const { data: existing } = await adminClient
      .from("preachers")
      .select("*")
      .ilike("name", trimmedName)
      .maybeSingle();

    if (existing) {
      return NextResponse.json({ data: existing, existed: true });
    }

    // Insert new preacher
    const { data, error } = await adminClient
      .from("preachers")
      .insert({ name: trimmedName })
      .select()
      .single();

    if (error) throw error;
    await logAdminAction(user, "preacher.create", { type: "preacher", id: data?.id }, { name: trimmedName });
    return NextResponse.json({ data, existed: false });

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
    const { id, name } = body;

    if (!id) {
      return NextResponse.json({ error: "Preacher ID is required" }, { status: 400 });
    }
    if (!name || typeof name !== "string" || !name.trim()) {
      return NextResponse.json({ error: "Preacher name is required" }, { status: 400 });
    }

    const { data, error } = await adminClient
      .from("preachers")
      .update({ name: name.trim() })
      .eq("id", id)
      .select()
      .single();

    if (error) throw error;
    await logAdminAction(user, "preacher.update", { type: "preacher", id }, { name: name.trim() });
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
      return NextResponse.json({ error: "Preacher ID is required" }, { status: 400 });
    }

    const { error } = await adminClient
      .from("preachers")
      .delete()
      .eq("id", id);

    if (error) throw error;
    await logAdminAction(user, "preacher.delete", { type: "preacher", id });
    refreshAllPublicPages();
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: getErrorMessage(error) }, { status: 500 });
  }
}
