// Fictional Moroccan legal demo data. Do NOT replace with real client data.
// Reference date used across the app: 28 يوليوز 2026.
// Visible values are Arabic; identifiers and field names stay English.

import type { RolePreset } from "@dossier-calm/contracts";

export type Priority = "high" | "medium" | "low";
export type DossierStage = "investigation" | "pleading" | "deliberation" | "enforcement";
export type DossierStatus = "open" | "closed" | "pending";
export type DossierCategory = "civil" | "commercial" | "penal" | "family";
export type ClientType = "individual" | "organization";
export type ClientStatus = "active" | "inactive";
export type HearingStatus = "scheduled" | "confirmed";
export type DeadlineStatus = "late" | "due";
export type DocSource = "cabinet" | "adverse" | "court" | "client" | "internal";

export interface Client {
  id: string;
  name: string;
  type: ClientType;
  phone: string;
  email: string;
  dossierCount: number;
  balanceMAD: number;
  status: ClientStatus;
  /** Preferred correspondence language of the client, not of the interface. */
  language: "fr" | "ar";
}

export interface Dossier {
  id: string;
  ref: string;
  title: string;
  parties: string;
  clientId: string;
  clientName: string;
  category: DossierCategory;
  court: string;
  stage: DossierStage;
  responsible: string;
  nextAction: string;
  nextDate: string; // ISO date
  status: DossierStatus;
  confidential?: boolean;
  urgency: Priority;
}

export interface Hearing {
  id: string;
  time: string;
  court: string;
  dossierRef: string;
  title: string;
  status: HearingStatus;
  /** Distinguishes a court hearing from a client appointment (drives icon/label). */
  kind: "hearing" | "appointment";
}

export interface Deadline {
  id: string;
  when: string; // "اليوم", "غداً", "30 يوليوز 2026"
  label: string;
  dossierRef: string;
  parties: string;
  status: DeadlineStatus;
}

export interface Task {
  id: string;
  title: string;
  detail: string;
  due: "late" | "today" | "upcoming";
  dueLabel: string;
  priority: Priority;
  assignee: string;
  done: boolean;
  dossierRef?: string;
}

export interface RecentDossier {
  id: string;
  ref: string;
  parties: string;
  openedLabel: string;
}

export interface DocumentRow {
  id: string;
  name: string;
  dossierRef: string;
  source: DocSource;
  version: string;
  uploadedAt: string;
}

/** A lawyer or an authorised assistant inside the cabinet. */
export interface CabinetMember {
  id: string;
  name: string;
  /** Two-character avatar fallback — Arabic names do not initialise well. */
  initials: string;
  /** Seeds the member's functional permissions — see `lib/session.ts`. */
  rolePreset: RolePreset;
  role: string;
  status: "active" | "inactive";
  access: "all" | "assigned" | "selected" | "allExcept";
  permissions: { finances: boolean; team: boolean; settings: boolean; delete: boolean };
  dossierCount: number;
}

export interface TimelineEvent {
  id: string;
  date: string;
  label: string;
}

export const hearings: Hearing[] = [
  {
    id: "h1",
    time: "09:30",
    court: "المحكمة الابتدائية بالدار البيضاء",
    dossierRef: "SOC-2026-0412",
    title: "شركة أطلس للاستيراد ضد كريم بنعلي",
    status: "scheduled",
    kind: "hearing",
  },
  {
    id: "h2",
    time: "11:00",
    court: "محكمة الاستئناف بالدار البيضاء",
    dossierRef: "COM-2025-0876",
    title: "دلتا ش.م.م ضد شركة نور للاستثمار",
    status: "scheduled",
    kind: "hearing",
  },
  {
    id: "h3",
    time: "15:00",
    court: "موعد بمقر المكتب",
    dossierRef: "COM-2026-0330",
    title: "شركة النور ش.م.م — تحيين الملف",
    status: "confirmed",
    kind: "appointment",
  },
];

export const deadlines: Deadline[] = [
  {
    id: "d1",
    when: "اليوم",
    label: "إيداع المذكرة",
    dossierRef: "CIV-2026-0135",
    parties: "فاطمة الزهراء العمراني ضد بنك الأمل",
    status: "late",
  },
  {
    id: "d2",
    when: "غداً",
    label: "إيداع المذكرة الجوابية",
    dossierRef: "COM-2026-0219",
    parties: "مرحبا للوجستيك ضد ترانسميد ش.م.م",
    status: "late",
  },
  {
    id: "d3",
    when: "30 يوليوز 2026",
    label: "الإدلاء بالوثائق التكميلية",
    dossierRef: "SOC-2026-0412",
    parties: "شركة أطلس للاستيراد ضد كريم بنعلي",
    status: "due",
  },
];

export const nextActions: Deadline[] = [
  {
    id: "n1",
    when: "1 غشت 2026",
    label: "تبليغ المقال الافتتاحي إلى الطرف الخصم",
    dossierRef: "FAM-2026-0051",
    parties: "السيد والسيدة ب.",
    status: "due",
  },
  {
    id: "n2",
    when: "3 غشت 2026",
    label: "تحضير المرافعة",
    dossierRef: "PEN-2026-0023",
    parties: "النيابة العامة ضد ع. الإدريسي",
    status: "due",
  },
];

export const tasks: Task[] = [
  {
    id: "t1",
    title: "تحرير المذكرة",
    detail: "فاطمة الزهراء العمراني ضد بنك الأمل",
    due: "late",
    dueLabel: "متأخرة",
    priority: "high",
    assignee: "الأستاذ أمين",
    done: false,
    dossierRef: "CIV-2026-0135",
  },
  {
    id: "t2",
    title: "الاتصال بالموكل — مرحبا للوجستيك",
    detail: "تحيين بشأن الوثائق الناقصة",
    due: "today",
    dueLabel: "اليوم",
    priority: "high",
    assignee: "الأستاذ أمين",
    done: false,
    dossierRef: "COM-2026-0219",
  },
  {
    id: "t3",
    title: "تحضير الجلسة",
    detail: "دلتا ش.م.م ضد شركة نور للاستثمار",
    due: "today",
    dueLabel: "اليوم",
    priority: "medium",
    assignee: "الأستاذ أمين",
    done: false,
    dossierRef: "COM-2025-0876",
  },
  {
    id: "t4",
    title: "مراجعة المذكرة الجوابية",
    detail: "النسخة الثانية في انتظار الاعتماد",
    due: "upcoming",
    dueLabel: "30 يوليوز 2026",
    priority: "medium",
    assignee: "المساعدة سلمى",
    done: false,
    dossierRef: "COM-2026-0219",
  },
  {
    id: "t5",
    title: "ترتيب الوثائق الواردة من المحكمة",
    detail: "كتابة الضبط — المحكمة الابتدائية بالدار البيضاء",
    due: "upcoming",
    dueLabel: "1 غشت 2026",
    priority: "low",
    assignee: "المتمرن يونس",
    done: false,
    dossierRef: "SOC-2026-0412",
  },
];

export const recentDossiers: RecentDossier[] = [
  {
    id: "r1",
    ref: "CIV-2026-0135",
    parties: "فاطمة الزهراء العمراني ضد بنك الأمل",
    openedLabel: "منذ 45 دقيقة",
  },
  {
    id: "r2",
    ref: "COM-2026-0219",
    parties: "مرحبا للوجستيك ضد ترانسميد ش.م.م",
    openedLabel: "منذ ساعتين",
  },
  {
    id: "r3",
    ref: "SOC-2026-0412",
    parties: "شركة أطلس للاستيراد ضد كريم بنعلي",
    openedLabel: "منذ يوم",
  },
  { id: "r4", ref: "FAM-2026-0051", parties: "السيد والسيدة ب.", openedLabel: "منذ يومين" },
  {
    id: "r5",
    ref: "PEN-2026-0023",
    parties: "النيابة العامة ضد ع. الإدريسي",
    openedLabel: "منذ 3 أيام",
  },
];

export const clients: Client[] = [
  {
    id: "c1",
    name: "فاطمة الزهراء العمراني",
    type: "individual",
    phone: "+212 6 61 22 33 44",
    email: "fz.elamrani@example.ma",
    dossierCount: 2,
    balanceMAD: 4200,
    status: "active",
    language: "ar",
  },
  {
    id: "c2",
    name: "شركة أطلس للاستيراد",
    type: "organization",
    phone: "+212 5 22 45 67 89",
    email: "contact@atlasimport.ma",
    dossierCount: 5,
    balanceMAD: 12800,
    status: "active",
    language: "fr",
  },
  {
    id: "c3",
    name: "مرحبا للوجستيك",
    type: "organization",
    phone: "+212 5 22 90 11 22",
    email: "juridique@marhaba-log.ma",
    dossierCount: 3,
    balanceMAD: 0,
    status: "active",
    language: "ar",
  },
  {
    id: "c4",
    name: "كريم بنعلي",
    type: "individual",
    phone: "+212 6 12 34 56 78",
    email: "k.benali@example.ma",
    dossierCount: 1,
    balanceMAD: 0,
    status: "active",
    language: "ar",
  },
  {
    id: "c5",
    name: "شركة النور ش.م.م",
    type: "organization",
    phone: "+212 5 22 11 22 33",
    email: "contact@ennour.ma",
    dossierCount: 2,
    balanceMAD: 3400,
    status: "active",
    language: "ar",
  },
  {
    id: "c6",
    name: "السيد والسيدة ب.",
    type: "individual",
    phone: "+212 6 55 44 33 22",
    email: "confidentiel@example.ma",
    dossierCount: 1,
    balanceMAD: 0,
    status: "active",
    language: "ar",
  },
  {
    id: "c7",
    name: "تكنوفا ش.م.م",
    type: "organization",
    phone: "+212 5 22 77 88 99",
    email: "legal@technova.ma",
    dossierCount: 1,
    balanceMAD: 6500,
    status: "inactive",
    language: "fr",
  },
  {
    id: "c8",
    name: "ع. الإدريسي",
    type: "individual",
    phone: "+212 6 99 88 77 66",
    email: "a.elidrissi@example.ma",
    dossierCount: 1,
    balanceMAD: 0,
    status: "active",
    language: "ar",
  },
  {
    id: "c9",
    name: "البناء بلوس ش.م.م",
    type: "organization",
    phone: "+212 5 22 33 44 55",
    email: "contact@batirplus.ma",
    dossierCount: 1,
    balanceMAD: 2100,
    status: "active",
    language: "ar",
  },
];

export const dossiers: Dossier[] = [
  {
    id: "CIV-2026-0135",
    ref: "CIV-2026-0135",
    title: "الطعن في حجز بنكي",
    parties: "فاطمة الزهراء العمراني ضد بنك الأمل",
    clientId: "c1",
    clientName: "فاطمة الزهراء العمراني",
    category: "civil",
    court: "المحكمة الابتدائية بالدار البيضاء — الغرفة المدنية",
    stage: "investigation",
    responsible: "الأستاذ أمين",
    nextAction: "إيداع المذكرة",
    nextDate: "2026-07-28",
    status: "open",
    urgency: "high",
  },
  {
    id: "SOC-2026-0412",
    ref: "SOC-2026-0412",
    title: "فسخ عقد تجاري",
    parties: "شركة أطلس للاستيراد ضد كريم بنعلي",
    clientId: "c2",
    clientName: "شركة أطلس للاستيراد",
    category: "commercial",
    court: "المحكمة الابتدائية بالدار البيضاء — الغرفة التجارية",
    stage: "pleading",
    responsible: "الأستاذ أمين",
    nextAction: "جلسة المرافعة",
    nextDate: "2026-07-28",
    status: "open",
    urgency: "medium",
  },
  {
    id: "COM-2025-0876",
    ref: "COM-2025-0876",
    title: "استئناف — نزاع نقل",
    parties: "دلتا ش.م.م ضد شركة نور للاستثمار",
    clientId: "c3",
    clientName: "مرحبا للوجستيك",
    category: "commercial",
    court: "محكمة الاستئناف بالدار البيضاء",
    stage: "pleading",
    responsible: "الأستاذ أمين",
    nextAction: "جلسة",
    nextDate: "2026-07-28",
    status: "open",
    urgency: "medium",
  },
  {
    id: "COM-2026-0219",
    ref: "COM-2026-0219",
    title: "استخلاص دين",
    parties: "مرحبا للوجستيك ضد ترانسميد ش.م.م",
    clientId: "c3",
    clientName: "مرحبا للوجستيك",
    category: "commercial",
    court: "المحكمة الابتدائية بالدار البيضاء — الغرفة التجارية",
    stage: "investigation",
    responsible: "الأستاذ أمين",
    nextAction: "إيداع المذكرة الجوابية",
    nextDate: "2026-07-29",
    status: "open",
    urgency: "high",
  },
  {
    id: "FAM-2026-0051",
    ref: "FAM-2026-0051",
    title: "مسطرة طلاق بالاتفاق",
    parties: "السيد والسيدة ب.",
    clientId: "c6",
    clientName: "السيد والسيدة ب.",
    category: "family",
    court: "قسم قضاء الأسرة — الدار البيضاء",
    stage: "investigation",
    responsible: "الأستاذ أمين",
    nextAction: "تبليغ المقال الافتتاحي",
    nextDate: "2026-08-01",
    status: "open",
    confidential: true,
    urgency: "medium",
  },
  {
    id: "PEN-2026-0023",
    ref: "PEN-2026-0023",
    title: "دفاع جنائي — خيانة الأمانة",
    parties: "النيابة العامة ضد ع. الإدريسي",
    clientId: "c8",
    clientName: "ع. الإدريسي",
    category: "penal",
    court: "المحكمة الابتدائية بالدار البيضاء — الغرفة الجنحية",
    stage: "investigation",
    responsible: "الأستاذ أمين",
    nextAction: "تحضير المرافعة",
    nextDate: "2026-08-03",
    status: "open",
    confidential: true,
    urgency: "high",
  },
  {
    id: "SOC-2025-0677",
    ref: "SOC-2025-0677",
    title: "نزاع حول عقد تقديم خدمات",
    parties: "تكنوفا ش.م.م ضد غلوبال ريتيل",
    clientId: "c7",
    clientName: "تكنوفا ش.م.م",
    category: "commercial",
    court: "المحكمة الابتدائية بالدار البيضاء — الغرفة التجارية",
    stage: "deliberation",
    responsible: "الأستاذ أمين",
    nextAction: "في انتظار المداولة",
    nextDate: "2026-08-15",
    status: "pending",
    urgency: "low",
  },
  {
    id: "CON-2026-0188",
    ref: "CON-2026-0188",
    title: "نزاع في ميدان البناء",
    parties: "البناء بلوس ش.م.م ضد إقامة الوفاء",
    clientId: "c9",
    clientName: "البناء بلوس ش.م.م",
    category: "civil",
    court: "المحكمة الابتدائية بالدار البيضاء — الغرفة المدنية",
    stage: "investigation",
    responsible: "الأستاذ أمين",
    nextAction: "موعد الخبرة",
    nextDate: "2026-08-10",
    status: "open",
    urgency: "low",
  },
];

export const documents: DocumentRow[] = [
  {
    id: "doc1",
    name: "المذكرة — النسخة 3.pdf",
    dossierRef: "CIV-2026-0135",
    source: "cabinet",
    version: "v3",
    uploadedAt: "27 يوليوز 2026",
  },
  {
    id: "doc2",
    name: "محضر التبليغ.pdf",
    dossierRef: "CIV-2026-0135",
    source: "court",
    version: "v1",
    uploadedAt: "20 يوليوز 2026",
  },
  {
    id: "doc3",
    name: "العقد التجاري الموقع.pdf",
    dossierRef: "SOC-2026-0412",
    source: "client",
    version: "v1",
    uploadedAt: "15 يوليوز 2026",
  },
  {
    id: "doc4",
    name: "المذكرة الجوابية — مسودة.docx",
    dossierRef: "COM-2026-0219",
    source: "cabinet",
    version: "v2",
    uploadedAt: "26 يوليوز 2026",
  },
  {
    id: "doc5",
    name: "جواب الطرف الخصم.pdf",
    dossierRef: "COM-2025-0876",
    source: "adverse",
    version: "v1",
    uploadedAt: "22 يوليوز 2026",
  },
  {
    id: "doc6",
    name: "مذكرة داخلية — الاستراتيجية.md",
    dossierRef: "PEN-2026-0023",
    source: "internal",
    version: "v1",
    uploadedAt: "18 يوليوز 2026",
  },
  {
    id: "doc7",
    name: "استدعاء للجلسة.pdf",
    dossierRef: "FAM-2026-0051",
    source: "court",
    version: "v1",
    uploadedAt: "10 يوليوز 2026",
  },
];

export const cabinetMembers: CabinetMember[] = [
  {
    id: "u1",
    name: "الأستاذ أمين",
    initials: "أم",
    rolePreset: "OWNER",
    role: "محامٍ شريك",
    status: "active",
    access: "all",
    permissions: { finances: true, team: true, settings: true, delete: true },
    dossierCount: 24,
  },
  {
    id: "u2",
    name: "الأستاذة صوفيا",
    initials: "صو",
    rolePreset: "ASSOCIATE_LAWYER",
    role: "محامية متعاونة",
    status: "active",
    access: "allExcept",
    permissions: { finances: false, team: false, settings: false, delete: false },
    dossierCount: 12,
  },
  {
    id: "u3",
    name: "المساعدة سلمى",
    initials: "سل",
    rolePreset: "LEGAL_ASSISTANT",
    role: "مساعدة قانونية",
    status: "active",
    access: "assigned",
    permissions: { finances: false, team: false, settings: false, delete: false },
    dossierCount: 8,
  },
  {
    id: "u4",
    name: "المتمرن يونس",
    initials: "يو",
    rolePreset: "TRAINEE",
    role: "محامٍ متمرن",
    status: "active",
    access: "selected",
    permissions: { finances: false, team: false, settings: false, delete: false },
    dossierCount: 3,
  },
  {
    id: "u5",
    name: "المساعدة نادية",
    initials: "نا",
    rolePreset: "SECRETARY",
    role: "مساعدة إدارية",
    status: "active",
    access: "assigned",
    permissions: { finances: false, team: false, settings: false, delete: false },
    dossierCount: 6,
  },
];

/** The signed-in member in this prototype: the cabinet's lead lawyer. */
export const currentMember: CabinetMember = cabinetMembers[0];

export function dossierById(id: string): Dossier | undefined {
  return dossiers.find((d) => d.id === id);
}

export function timelineForDossier(_id: string) {
  return [
    { id: "e1", date: "27 يوليوز 2026", label: "إيداع المذكرة بكتابة الضبط" },
    { id: "e2", date: "20 يوليوز 2026", label: "التوصل بوثيقة من المحكمة" },
    { id: "e3", date: "12 يوليوز 2026", label: "جلسة تهيئة — تأجيل" },
    { id: "e4", date: "1 يوليوز 2026", label: "تبليغ المقال الافتتاحي" },
    { id: "e5", date: "20 يونيو 2026", label: "فتح الملف" },
  ];
}
