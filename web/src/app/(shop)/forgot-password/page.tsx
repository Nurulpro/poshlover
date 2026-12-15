"use client";

import { useState } from "react";
import { Field } from "@/components/checkout-form";
import { call, message } from "@/lib/client";

export default function ForgotPassword() {
  const [sent, setSent] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email"));
    setBusy(true);
    setError("");
    try {
      await call("/auth/forgot", "POST", { email });
      setSent(email);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wrap pt-10">
      <div className="max-w-sm">
        <h1 className="text-3xl">{sent ? "Check your email" : "Forgot your password?"}</h1>
        {sent ? (
          <p role="status" className="mt-3">
            If {sent} has an account, we&apos;ve sent it a link to choose a new password. The link works for 30 minutes. Check your spam
            folder if you don&apos;t see it.
          </p>
        ) : (
          <form onSubmit={submit} className="mt-3 space-y-4">
            <p>Enter your email and we&apos;ll send you a link to choose a new one.</p>
            <Field label="Email" name="email" type="email" autoComplete="email" required />
            <p role="alert" className="text-sale empty:hidden">
              {error}
            </p>
            <button className="btn w-full" disabled={busy}>
              Send link
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
