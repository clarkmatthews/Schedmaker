"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  activateAction,
  confirmPasswordResetAction,
  loginAction,
  requestPasswordResetAction,
  signupAction,
} from "@/lib/actions/auth";
import { TIMEZONES } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label, Select } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";

export function LoginForm({ callbackUrl }: { callbackUrl?: string | null } = {}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // Kept in state so the fields survive the second step (React resets forms after an action).
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [needsCode, setNeedsCode] = useState(false);

  return (
    <form
      className="space-y-4"
      action={async (formData) => {
        setPending(true);
        setError(null);
        const result = await loginAction(formData);
        if (result && "needsCode" in result && result.needsCode) setNeedsCode(true);
        if (result?.error || (result && "needsCode" in result && result.needsCode)) {
          setError(result.error ?? null);
          setPending(false);
        }
      }}
    >
      {callbackUrl ? <input type="hidden" name="callbackUrl" value={callbackUrl} /> : null}
      <div>
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          readOnly={needsCode}
        />
      </div>
      <div>
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          readOnly={needsCode}
        />
      </div>
      {needsCode ? (
        <div>
          <Label htmlFor="code">Authenticator code</Label>
          <Input
            id="code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            required
            placeholder="123456 or a recovery code"
          />
          <p className="mt-1 text-xs text-muted">
            Open your authenticator app and enter the 6-digit code for Schedmaker.
          </p>
        </div>
      ) : null}
      <FieldError message={error} />
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Signing in…" : "Log in"}
      </Button>
      <p className="text-center text-sm text-muted">
        <Link href="/reset" className="text-teal hover:underline">
          Forgot password?
        </Link>
      </p>
    </form>
  );
}

export function SignupForm() {
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);

  if (done) {
    return (
      <p className="text-sm text-ink">
        Check your email. A new address gets an activation link. An address that
        already has an account gets a reminder to log in or reset the password.
        In local development the message is printed in the server console.
      </p>
    );
  }

  return (
    <form
      className="space-y-4"
      action={async (formData) => {
        setPending(true);
        const result = await signupAction(formData);
        setPending(false);
        if (result.error) setError(result.error);
        else setDone(true);
      }}
    >
      <div>
        <Label htmlFor="name">Name</Label>
        <Input id="name" name="name" />
      </div>
      <div>
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" required />
      </div>
      <FieldError message={error} />
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Creating…" : "Create account"}
      </Button>
    </form>
  );
}

export function ActivateForm({
  token,
  defaultName,
  defaultPhone,
}: {
  token: string;
  defaultName: string;
  defaultPhone: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <form
      className="space-y-4"
      action={async (formData) => {
        setPending(true);
        const result = await activateAction(token, formData);
        if (result?.error) {
          setError(result.error);
          setPending(false);
        }
      }}
    >
      <div>
        <Label htmlFor="name">Name</Label>
        <Input id="name" name="name" defaultValue={defaultName} required />
      </div>
      <div>
        <Label htmlFor="phoneNumber">Phone</Label>
        <PhoneInput id="phoneNumber" name="phoneNumber" defaultValue={defaultPhone} />
      </div>
      <div>
        <Label htmlFor="password">Password</Label>
        <Input id="password" name="password" type="password" minLength={8} required />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="tos" value="yes" />
        I agree to the terms and conditions
      </label>
      <FieldError message={error} />
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Activating…" : "Activate account"}
      </Button>
    </form>
  );
}

export function ResetRequestForm() {
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (done) {
    return (
      <p className="text-sm text-ink">
        If that email exists, we sent a reset link. In local development it is
        printed in the server console.
      </p>
    );
  }

  return (
    <form
      className="space-y-4"
      action={async (formData) => {
        const result = await requestPasswordResetAction(formData);
        if (result.error) setError(result.error);
        else setDone(true);
      }}
    >
      <div>
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" required />
      </div>
      <FieldError message={error} />
      <Button type="submit" className="w-full">
        Send reset link
      </Button>
    </form>
  );
}

export function ResetConfirmForm({ token }: { token: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <form
      className="space-y-4"
      action={async (formData) => {
        setPending(true);
        const result = await confirmPasswordResetAction(token, formData);
        if (result?.error) {
          setError(result.error);
          setPending(false);
        }
      }}
    >
      <div>
        <Label htmlFor="password">New password</Label>
        <Input id="password" name="password" type="password" minLength={8} required />
      </div>
      <FieldError message={error} />
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Saving…" : "Update password"}
      </Button>
    </form>
  );
}

export function NewCompanyForm({
  teamNames,
}: {
  teamNames: string[];
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const options = teamNames.length > 0 ? teamNames : ["Team"];

  return (
    <form
      className="space-y-4"
      action={async (formData) => {
        setPending(true);
        const { createCompanyAction } = await import("@/lib/actions/company");
        const result = await createCompanyAction(formData);
        if (result.error) {
          setError(result.error);
          setPending(false);
          return;
        }
        router.push(`/app/companies/${result.companyId}/employees`);
      }}
    >
      <div>
        <Label htmlFor="name">Company name</Label>
        <Input id="name" name="name" required />
      </div>
      <div>
        <Label htmlFor="team">First team</Label>
        <Select id="team" name="team" defaultValue={options[0]}>
          {options.map((team) => (
            <option key={team} value={team}>
              {team}
            </option>
          ))}
        </Select>
      </div>
      <div>
        <Label htmlFor="timezone">Timezone</Label>
        <Select id="timezone" name="timezone" defaultValue="UTC">
          {TIMEZONES.map((zone) => (
            <option key={zone} value={zone}>
              {zone}
            </option>
          ))}
        </Select>
      </div>
      <FieldError message={error} />
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Creating…" : "Create company"}
      </Button>
    </form>
  );
}
