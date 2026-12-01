"use client";

import { AccessGate } from "@/components/AccessGate";
import { AppShell } from "@/components/AppShell";
import { ErrorBoundary } from "@/components/ErrorBoundary";

export default function Page() {
  return (
    <ErrorBoundary>
      <AccessGate>
        {({ access, openAdmin, signOutAccess }) => (
          <AppShell
            access={access}
            onOpenAdmin={openAdmin}
            onSignOutAccess={signOutAccess}
          />
        )}
      </AccessGate>
    </ErrorBoundary>
  );
}
