import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { AuthHeader } from "@/components/marketing/site-header";
import { ConsentForm } from "@/components/agents/consent-form";
import { getUserCompanies } from "@/lib/permissions";
import { agentAccess, scopeBlockers } from "@/lib/oauth/access";
import { checkAuthorizeRequest, redirectWith, type AuthorizeParams } from "@/lib/oauth/authorize";
import { redirectLabel } from "@/lib/oauth/clients";
import { headersOrigin } from "@/lib/oauth/tokens";
import { AGENT_SCOPES } from "@/lib/oauth/scopes";

export const metadata = { title: "Connect an app · Schedmaker" };

const KEYS: (keyof AuthorizeParams)[] = [
  "client_id",
  "redirect_uri",
  "response_type",
  "code_challenge",
  "code_challenge_method",
  "state",
  "scope",
  "resource",
];

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen">
      <AuthHeader />
      <main className="mx-auto max-w-lg px-6 py-12">{children}</main>
    </div>
  );
}

export default async function AuthorizePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const params: AuthorizeParams = {};
  for (const key of KEYS) {
    const value = raw[key];
    const first = Array.isArray(value) ? value[0] : value;
    if (first) params[key] = first;
  }

  const session = await auth();
  if (!session?.user?.id) {
    const query = new URLSearchParams(params as Record<string, string>).toString();
    redirect(`/?callbackUrl=${encodeURIComponent(`/oauth/authorize?${query}`)}`);
  }

  const origin = headersOrigin(await headers());
  const check = origin
    ? await checkAuthorizeRequest(params, origin)
    : { kind: "fatal" as const, message: "Could not tell which address this request came to." };
  if (check.kind === "redirect") redirect(check.url);
  if (check.kind === "fatal") {
    return (
      <Shell>
        <h1 className="mb-3 text-2xl font-bold text-ink">Can&rsquo;t connect this app</h1>
        <p className="text-sm text-muted">{check.message}</p>
      </Shell>
    );
  }

  const memberships = await getUserCompanies(session.user.id, Boolean(session.user.support));
  const companies = [];
  for (const company of memberships) {
    if (!company.agentsEnabled) continue;
    try {
      const { company: agentCompany, access } = await agentAccess(session.user.id, company.id);
      companies.push({
        id: agentCompany.id,
        name: agentCompany.name,
        blockers: scopeBlockers(access, agentCompany),
      });
    } catch {
      // Not a member any more, or turned off: leave it out.
    }
  }

  const denyUrl = redirectWith(check.redirectUri, {
    error: "access_denied",
    error_description: "The person declined.",
    state: check.state,
    iss: origin,
  });

  return (
    <Shell>
      <ConsentForm
        params={params as Record<string, string>}
        clientName={check.client.name}
        redirectHost={redirectLabel(check.redirectUri)}
        userName={session.user.name || session.user.email || "you"}
        companies={companies}
        scopes={AGENT_SCOPES.map((scope) => ({ ...scope }))}
        requested={check.requested}
        denyUrl={denyUrl}
      />
    </Shell>
  );
}
