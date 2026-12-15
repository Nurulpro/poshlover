import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminShell } from "@/components/admin/shell";
import { StoreProvider } from "@/components/store";

export const metadata: Metadata = {
  title: { default: "Admin", template: "%s | Poshlover admin" },
  robots: { index: false },
};

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <StoreProvider>
      <Suspense>
        <AdminShell>{children}</AdminShell>
      </Suspense>
    </StoreProvider>
  );
}
