export type RecordKind = "schedule" | "solicit";

export type RecordLifecycle = "active" | "done" | "archived";

export type RecordStatus = "pending" | "done" | "cancelled";

export type ArchivedReason = "auto" | "manual" | "done";

export type SolicitFolderBasis = "archivedAt" | "eventDate" | "group";

export type DateFormatPref = "locale" | "MM/DD/YYYY" | "DD/MM/YYYY" | "YYYY-MM-DD";

export interface ContactPerson {
  name: string;
  role?: string | null;
  phone?: string | null;
  email?: string | null;
}

export type ConfidenceMap = Record<string, number>;

export interface SolicitRecord {
  id: string;
  kind: RecordKind;
  dualPurpose?: boolean;
  title: string;
  summary: string | null;
  category: string | null;
  topics: string[];
  groupId: string | null;
  organizerName: string | null;

  // Normalized ISO 8601 date/time fields
  startISO: string | null; // YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss
  endISO: string | null;
  allDay: boolean;
  timezone: string | null;
  recurrence: string | null;
  rsvpDeadlineISO: string | null;
  yearInferred?: boolean;

  // Location
  venue: string | null;
  address: string | null;
  city: string | null;
  mapLink: string | null;

  // Contacts & links
  contacts: ContactPerson[];
  socialLinks: string[];
  website: string | null;

  // Event / solicitation details
  fees: string | null;
  paymentInfo: string | null;
  dressCode: string | null;
  requirements: string | null;
  agenda: string | null;
  sponsors: string[];
  notes: string | null;
  rawText: string | null;

  // AI quality metadata
  confidence: ConfidenceMap;
  ambiguities: string[];

  // Stored image IDs in IndexedDB images store
  imageId: string | null;
  thumbId: string | null;

  // Lifecycle & status
  status: RecordStatus;
  lifecycle: RecordLifecycle;
  doneAt: string | null;
  archivedAt: string | null;
  archivedReason: ArchivedReason | null;
  archiveNote: string | null;

  // Timestamps
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface Group {
  id: string;
  name: string;
  aliases: string[];
  color: string;
  usualVenue?: string | null;
  typicalContact?: ContactPerson | null;
  dateFormatPref?: "auto" | "MM/DD" | "DD/MM";
  createdAt: string;
  updatedAt: string;
}

export interface Correction {
  id: string;
  field: string;
  aiValue: string;
  correctedValue: string;
  groupId: string | null;
  groupName?: string | null;
  organizerName?: string | null;
  context?: string | null;
  count: number;
  createdAt: string;
  updatedAt: string;
}

export interface ImageBlobRecord {
  id: string;
  recordId: string;
  blob: Blob;
  mimeType: string;
  width: number;
  height: number;
  size: number;
  isThumb: boolean;
  createdAt: string;
}

export interface ExportDefaults {
  format: "pdf" | "png";
  layout: "card" | "compact" | "calendar";
  includeThumbnail: boolean;
  paperSize: "a4" | "letter";
  title: string;
}

export interface Settings {
  model: string;
  temperature: number;
  dateFormat: DateFormatPref;
  timezone: string;
  customInstructions: string;
  exportDefaults: ExportDefaults;
  imageMaxSize: number;
  imageQuality: number;
  aiEconomyMode: boolean;
  notificationsEnabled: boolean;
  notificationSound: boolean;
  reminderMinutesBefore: number[];
  autoArchive: boolean;
  autoArchiveGraceDays: number;
  solicitFolderBasis: SolicitFolderBasis;
}

export interface ExtractionDraft {
  kind: RecordKind;
  dualPurpose?: boolean;
  title: string;
  summary: string | null;
  category: string | null;
  topics: string[];
  groupName: string | null;
  organizerName: string | null;
  startDate: string | null; // YYYY-MM-DD
  endDate: string | null;   // YYYY-MM-DD
  startTime: string | null; // HH:mm
  endTime: string | null;   // HH:mm
  timezone: string | null;
  recurrence: string | null;
  rsvpDeadline: string | null; // YYYY-MM-DD or YYYY-MM-DDTHH:mm
  yearInferred: boolean;
  venue: string | null;
  fullAddress: string | null;
  city: string | null;
  mapLink: string | null;
  contacts: ContactPerson[];
  socialLinks: string[];
  website: string | null;
  fees: string | null;
  paymentDetails: string | null;
  dressCode: string | null;
  requirements: string | null;
  agenda: string | null;
  sponsors: string[];
  notes: string | null;
  rawText: string | null;
  confidence: ConfidenceMap;
  ambiguities: string[];
}

export interface RecordFilterState {
  search: string;
  groupId: string;
  category: string;
  topic: string;
  dateFrom: string;
  dateTo: string;
  timeBucket: "all" | "upcoming" | "past" | "unscheduled";
  hasImage: "all" | "yes" | "no";
  needsReview: boolean;
  status: "all" | RecordStatus;
  kind: "all" | RecordKind | "both";
  sortBy: "date" | "recent" | "title" | "group";
  sortDir: "asc" | "desc";
}

export interface FilterPreset {
  id: string;
  name: string;
  filters: RecordFilterState;
  createdAt: string;
}

export interface BackupPayload {
  version: number;
  exportedAt: string;
  settings: Settings;
  groups: Group[];
  records: SolicitRecord[];
  corrections: Correction[];
  presets: FilterPreset[];
  images?: Array<{
    id: string;
    recordId: string;
    mimeType: string;
    width: number;
    height: number;
    size: number;
    isThumb: boolean;
    createdAt: string;
    dataUrl: string;
  }>;
}
