"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { call, message } from "@/lib/client";
import { Field } from "./checkout-form";
import { useStore } from "./store";

export function ResetForm() {
  const token = useSearchParams().get("token") ?? "";
  const { refresh } = useStore();
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = new FormData(e.currentTarget).get("password");
    setBusy(true);
    setError("");
    try {
      await call("/auth/reset", "POST", { token, password });
      setDone(true);
      void refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <>
        <p role="status" className="mt-3">
          Your password is changed, and we signed you out on every device.
        </p>
        <Link href="/account" className="btn mt-6">
          Sign in
        </Link>
      </>
    );
  }
  return (
    <form onSubmit={submit} className="mt-5 space-y-4">
      <Field label="New password" hint="(8 characters or more)" name="password" type="password" autoComplete="new-password" required minLength={8} />
      {error && (
        <p role="alert" className="text-sale">
          {error}{" "}
          <Link href="/forgot-password" className="link">
            Get a new link
          </Link>
        </p>
      )}
      <button className="btn w-full" disabled={busy}>
        Save password
      </button>
    </form>
  );
}
