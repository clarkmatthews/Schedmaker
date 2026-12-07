"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/input";
import {
  confirmTwoFactorAction,
  disableTwoFactorAction,
  newRecoveryCodesAction,
  startTwoFactorAction,
} from "@/lib/actions/two-factor";

function groups(secret: string) {
  return secret.match(/.{1,4}/g)?.join(" ") ?? secret;
}

function RecoveryCodes({ codes }: { codes: string[] }) {
  return (
    <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
      <p className="font-medium text-ink">Save these recovery codes somewhere safe.</p>
      <p className="text-muted">
        Each one signs you in once if you lose your phone. They won&rsquo;t be shown again.
      </p>
      <ul className="grid grid-cols-2 gap-1 font-mono text-xs">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
    </div>
  );
}

export function TwoFactorSettings({
  enabled,
  recoveryLeft,
  required,
}: {
  enabled: boolean;
  recoveryLeft: number;
  required: boolean;
}) {
  const router = useRouter();
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [mode, setMode] = useState<"none" | "disable" | "codes">("none");

  return (
    <section className="space-y-3 rounded-lg border border-border bg-white p-5" id="two-step">
      <h2 className="text-lg font-semibold">Two-step sign-in</h2>
      {required && !enabled ? (
        <p className="rounded-md bg-amber-50 p-3 text-sm text-ink">
          Your account needs two-step sign-in before you can continue.
        </p>
      ) : null}
      <p className="text-sm text-muted">
        After your password, Schedmaker asks for a 6-digit code from an authenticator app such as Google
        Authenticator, 1Password or Authy. Someone who learns your password still can&rsquo;t sign in.
      </p>

      {codes ? <RecoveryCodes codes={codes} /> : null}

      {enabled ? (
        <>
          <p className="text-sm text-ink">
            <strong>On.</strong> {recoveryLeft} recovery code{recoveryLeft === 1 ? "" : "s"} left.
          </p>
          {mode === "none" ? (
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => setMode("codes")}>
                New recovery codes
              </Button>
              {!required ? (
                <Button type="button" variant="outline" onClick={() => setMode("disable")}>
                  Turn off
                </Button>
              ) : null}
            </div>
          ) : (
            <form
              className="space-y-3"
              action={(formData) =>
                start(async () => {
                  setError(null);
                  const password = String(formData.get("password") ?? "");
                  const code = String(formData.get("code") ?? "");
                  if (mode === "disable") {
                    const result = await disableTwoFactorAction(password, code);
                    if ("error" in result) return setError(result.error);
                    setMode("none");
                    router.refresh();
                  } else {
                    const result = await newRecoveryCodesAction(password, code);
                    if ("error" in result) return setError(result.error);
                    setCodes(result.recoveryCodes);
                    setMode("none");
                    router.refresh();
                  }
                })
              }
            >
              <div>
                <Label htmlFor="tf-password">Password</Label>
                <Input id="tf-password" name="password" type="password" required />
              </div>
              <div>
                <Label htmlFor="tf-code">Authenticator code</Label>
                <Input id="tf-code" name="code" inputMode="numeric" autoComplete="one-time-code" required />
              </div>
              <FieldError message={error} />
              <div className="flex gap-2">
                <Button type="submit" disabled={pending} variant={mode === "disable" ? "danger" : "primary"}>
                  {mode === "disable" ? "Turn off two-step sign-in" : "Make new codes"}
                </Button>
                <Button type="button" variant="ghost" onClick={() => setMode("none")}>
                  Cancel
                </Button>
              </div>
            </form>
          )}
        </>
      ) : setup ? (
        <form
          className="space-y-3"
          action={(formData) =>
            start(async () => {
              setError(null);
              const result = await confirmTwoFactorAction(String(formData.get("code") ?? ""));
              if ("error" in result) return setError(result.error);
              setCodes(result.recoveryCodes);
              setSetup(null);
              router.refresh();
            })
          }
        >
          <ol className="list-decimal space-y-2 pl-5 text-sm text-ink">
            <li>
              In your authenticator app, add an account and enter this key:
              <div className="mt-1 rounded bg-black/5 px-2 py-1 font-mono text-sm tracking-wider">
                {groups(setup.secret)}
              </div>
              <a href={setup.uri} className="mt-1 inline-block text-teal hover:underline">
                On this phone? Open it in your authenticator app
              </a>
            </li>
            <li>Enter the 6-digit code the app shows.</li>
          </ol>
          <div>
            <Label htmlFor="tf-confirm">Code</Label>
            <Input id="tf-confirm" name="code" inputMode="numeric" autoComplete="one-time-code" required />
          </div>
          <FieldError message={error} />
          <Button type="submit" disabled={pending}>
            {pending ? "Checking…" : "Turn on"}
          </Button>
        </form>
      ) : (
        <>
          <FieldError message={error} />
          <Button
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                setError(null);
                const result = await startTwoFactorAction();
                if ("error" in result) setError(result.error);
                else setSetup({ secret: result.secret, uri: result.uri });
              })
            }
          >
            Set up two-step sign-in
          </Button>
        </>
      )}
    </section>
  );
}
