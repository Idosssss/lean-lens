import { createClient } from "@supabase/supabase-js";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { SUPABASE_KEY, SUPABASE_URL, authConfigured } from "@/lib/supabase/config";

/** /s/<id>: a shared theorem. Opens the theorem with the sharer's note and lines marked. */
export default function SharePage(props: PageProps<"/s/[id]">) {
  return (
    <Suspense fallback={null}>
      <Open {...props} />
    </Suspense>
  );
}

async function Open({ params }: PageProps<"/s/[id]">): Promise<React.ReactNode> {
  const { id } = (await params) as { id: string };
  if (!/^[\w-]{10,32}$/.test(id) || !authConfigured()) notFound();
  const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
  const { data } = await sb.rpc("lean_lens_get_share", { share_id: id });
  const s = Array.isArray(data) ? data[0] : null;
  if (!s) notFound();
  const qs = new URLSearchParams({ ref: s.sha, file: s.path, share: id });
  if (s.decl) qs.set("decl", s.decl);
  redirect(`/${s.owner}/${s.repo}?${qs}`);
}
