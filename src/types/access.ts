export interface RenterStats {
  totalScans: number;
  todayScans: number;
  todayDate: string; // YYYY-MM-DD
  totalExports: number;
  totalSessions: number;
  lastActiveAt: string | null;
  lastDevice: string | null;
}

export interface RenterRecord {
  id: string;
  name: string;
  contact: string | null;
  planLabel: string | null;
  notes: string | null;
  accessCode: string;
  active: boolean;
  expiresAt: string | null; // YYYY-MM-DD
  allowAI: boolean;
  allowFallbackAI: boolean;
  allowExport: boolean;
  maxScansTotal: number | null;
  maxScansDaily: number | null;
  stats: RenterStats;
  createdAt: string;
  updatedAt: string;
}

export interface AccessRegistry {
  lockEnabled: boolean;
  renters: RenterRecord[];
  updatedAt: string;
}

export interface AccessPermissions {
  allowAI: boolean;
  allowFallbackAI: boolean;
  allowExport: boolean;
  scansRemainingToday: number | null;
  scansRemainingTotal: number | null;
}

export interface AccessVerifyResponse {
  valid: boolean;
  role: "admin" | "renter" | "open";
  lockEnabled: boolean;
  renterName?: string;
  planLabel?: string | null;
  expiresAt?: string | null;
  reason?: "missing" | "invalid" | "inactive" | "expired" | "quota";
  message?: string;
  permissions: AccessPermissions;
}
