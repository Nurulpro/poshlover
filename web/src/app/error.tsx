"use client";

export default function ErrorPage() {
  return (
    <main id="main" className="wrap py-24 text-center">
      <h1 className="text-3xl md:text-4xl">This page didn&apos;t load</h1>
      <p className="mt-3 text-soft">Something went wrong on our side. Your bag is safe.</p>
      <button className="btn mt-7" onClick={() => window.location.reload()}>
        Try again
      </button>
    </main>
  );
}
