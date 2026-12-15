"use client";

import Link from "next/link";
import { useState } from "react";
import { call, message } from "@/lib/client";
import type { User } from "@/lib/types";
import { Field } from "./checkout-form";

export function SignIn({ onDone, allowRegister = true }: { onDone: (u: User) => void; allowRegister?: boolean }) {
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { user } = await call<{ user: User }>(
        creating ? "/auth/register" : "/auth/login",
        "POST",
        Object.fromEntries(new FormData(e.currentTarget)),
      );
      onDone(user);
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }

  return (
    <div className="max-w-sm">
      <h1 className="text-3xl">{creating ? "Create an account" : "Sign in"}</h1>
      <form onSubmit={submit} className="mt-6 space-y-4">
        {creating && (
          <>
            <Field label="Full name" name="name" autoComplete="name" required maxLength={100} />
            <Field label="Mobile number" hint="(optional)" name="phone" type="tel" autoComplete="tel" placeholder="01712345678" />
          </>
        )}
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field
          label="Password"
          hint={creating ? "(8 characters or more)" : undefined}
          name="password"
          type="password"
          autoComplete={creating ? "new-password" : "current-password"}
          required
          minLength={creating ? 8 : undefined}
        />
        <p role="alert" className="text-sale empty:hidden">
          {error}
        </p>
        <button className="btn w-full" disabled={busy}>
          {creating ? "Create account" : "Sign in"}
        </button>
      </form>
      {!creating && (
        <p className="mt-5">
          <Link href="/forgot-password" className="link">
            Forgot your password?
          </Link>
        </p>
      )}
      {allowRegister && (
        <p className="mt-5">
          {creating ? "Already have an account? " : "New here? "}
          <button
            className="link font-semibold"
            onClick={() => {
              setCreating(!creating);
              setError("");
            }}
          >
            {creating ? "Sign in" : "Create an account"}
          </button>
        </p>
      )}
    </div>
  );
}
