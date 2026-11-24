import { AcceptInviteForm } from "@/components/auth/AcceptInviteForm";

export const dynamic = "force-dynamic";

export default async function AcceptInvitePage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; mode?: string }>;
}) {
  const params = await searchParams;

  return (
    <main id="main">
      <AcceptInviteForm
        initialStatus={params.status}
        initialMode={params.mode}
      />
    </main>
  );
}

