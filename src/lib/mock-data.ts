// Fictional Moroccan legal demo data. Do NOT replace with real client data.
// Reference date used across the app: 28 juillet 2026.

export type Priority = "high" | "medium" | "low";
export type DossierStage = "instruction" | "plaidoirie" | "délibéré" | "exécution";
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
  when: string; // "Aujourd'hui", "Demain", "30 juil. 2026"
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

export interface TeamMember {
  id: string;
  name: string;
  role: string;
  status: "active" | "inactive";
  access: "all" | "assigned" | "selected" | "allExcept";
  permissions: { finances: boolean; team: boolean; settings: boolean; delete: boolean };
  dossierCount: number;
}

export interface Party {
  id: string;
  role: string;
  name: string;
  represented: boolean;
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
    court: "Tribunal de Première Instance de Casablanca",
    dossierRef: "SOC-2026-0412",
    title: "Société Atlas Import c/ Karim Benali",
    status: "scheduled",
    kind: "hearing",
  },
  {
    id: "h2",
    time: "11:00",
    court: "Cour d’Appel de Casablanca",
    dossierRef: "COM-2025-0876",
    title: "Delta SARL c/ Société Nord Invest",
    status: "scheduled",
    kind: "hearing",
  },
  {
    id: "h3",
    time: "15:00",
    court: "Rendez-vous cabinet",
    dossierRef: "COM-2026-0330",
    title: "Société Lumière SARL — point d’étape",
    status: "confirmed",
    kind: "appointment",
  },
];

export const deadlines: Deadline[] = [
  {
    id: "d1",
    when: "Aujourd’hui",
    label: "Conclusions à déposer",
    dossierRef: "CIV-2026-0135",
    parties: "Fatima Zahra El Amrani c/ Banque Al Amal",
    status: "late",
  },
  {
    id: "d2",
    when: "Demain",
    label: "Mémoire en défense à déposer",
    dossierRef: "COM-2026-0219",
    parties: "Marhaba Logistics c/ TransMed SARL",
    status: "late",
  },
  {
    id: "d3",
    when: "30 juil. 2026",
    label: "Pièces complémentaires à produire",
    dossierRef: "SOC-2026-0412",
    parties: "Société Atlas Import c/ Karim Benali",
    status: "due",
  },
];

export const nextActions: Deadline[] = [
  {
    id: "n1",
    when: "1 août 2026",
    label: "Notifier l’assignation à la partie adverse",
    dossierRef: "FAM-2026-0051",
    parties: "M. et Mme B.",
    status: "due",
  },
  {
    id: "n2",
    when: "3 août 2026",
    label: "Préparer plaidoirie",
    dossierRef: "PEN-2026-0023",
    parties: "Ministère Public c/ A. El Idrissi",
    status: "due",
  },
];

export const tasks: Task[] = [
  {
    id: "t1",
    title: "Rédiger conclusions",
    detail: "Fatima Zahra El Amrani c/ Banque Al Amal",
    due: "late",
    dueLabel: "En retard",
    priority: "high",
    assignee: "Maître Amine",
    done: false,
    dossierRef: "CIV-2026-0135",
  },
  {
    id: "t2",
    title: "Appeler le client — Marhaba Logistics",
    detail: "Point sur pièces manquantes",
    due: "today",
    dueLabel: "Aujourd’hui",
    priority: "high",
    assignee: "Maître Amine",
    done: false,
    dossierRef: "COM-2026-0219",
  },
  {
    id: "t3",
    title: "Préparer audience",
    detail: "Delta SARL c/ Société Nord Invest",
    due: "today",
    dueLabel: "Aujourd’hui",
    priority: "medium",
    assignee: "Maître Amine",
    done: false,
    dossierRef: "COM-2025-0876",
  },
  {
    id: "t4",
    title: "Relire mémoire en défense",
    detail: "Version 2 à finaliser",
    due: "upcoming",
    dueLabel: "30 juil. 2026",
    priority: "medium",
    assignee: "Assistante Salma",
    done: false,
    dossierRef: "COM-2026-0219",
  },
  {
    id: "t5",
    title: "Classer les pièces reçues du tribunal",
    detail: "Greffe TPI Casablanca",
    due: "upcoming",
    dueLabel: "1 août 2026",
    priority: "low",
    assignee: "Stagiaire Younes",
    done: false,
    dossierRef: "SOC-2026-0412",
  },
];

export const recentDossiers: RecentDossier[] = [
  {
    id: "r1",
    ref: "CIV-2026-0135",
    parties: "Fatima Zahra El Amrani c/ Banque Al Amal",
    openedLabel: "Il y a 45 min",
  },
  {
    id: "r2",
    ref: "COM-2026-0219",
    parties: "Marhaba Logistics c/ TransMed SARL",
    openedLabel: "Il y a 2 h",
  },
  {
    id: "r3",
    ref: "SOC-2026-0412",
    parties: "Société Atlas Import c/ Karim Benali",
    openedLabel: "Il y a 1 j",
  },
  { id: "r4", ref: "FAM-2026-0051", parties: "M. et Mme B.", openedLabel: "Il y a 2 j" },
  {
    id: "r5",
    ref: "PEN-2026-0023",
    parties: "Ministère Public c/ A. El Idrissi",
    openedLabel: "Il y a 3 j",
  },
];

export const clients: Client[] = [
  {
    id: "c1",
    name: "Fatima Zahra El Amrani",
    type: "individual",
    phone: "+212 6 61 22 33 44",
    email: "fz.elamrani@example.ma",
    dossierCount: 2,
    balanceMAD: 4200,
    status: "active",
    language: "fr",
  },
  {
    id: "c2",
    name: "Société Atlas Import",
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
    name: "Marhaba Logistics",
    type: "organization",
    phone: "+212 5 22 90 11 22",
    email: "juridique@marhaba-log.ma",
    dossierCount: 3,
    balanceMAD: 0,
    status: "active",
    language: "fr",
  },
  {
    id: "c4",
    name: "Karim Benali",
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
    name: "Société Lumière SARL",
    type: "organization",
    phone: "+212 5 22 11 22 33",
    email: "contact@lumiere.ma",
    dossierCount: 2,
    balanceMAD: 3400,
    status: "active",
    language: "fr",
  },
  {
    id: "c6",
    name: "M. et Mme B.",
    type: "individual",
    phone: "+212 6 55 44 33 22",
    email: "confidentiel@example.ma",
    dossierCount: 1,
    balanceMAD: 0,
    status: "active",
    language: "fr",
  },
  {
    id: "c7",
    name: "TechNova SARL",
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
    name: "A. El Idrissi",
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
    name: "Bâtir Plus SARL",
    type: "organization",
    phone: "+212 5 22 33 44 55",
    email: "contact@batirplus.ma",
    dossierCount: 1,
    balanceMAD: 2100,
    status: "active",
    language: "fr",
  },
];

export const dossiers: Dossier[] = [
  {
    id: "CIV-2026-0135",
    ref: "CIV-2026-0135",
    title: "Contestation de saisie bancaire",
    parties: "Fatima Zahra El Amrani c/ Banque Al Amal",
    clientId: "c1",
    clientName: "Fatima Zahra El Amrani",
    category: "civil",
    court: "TPI Casablanca — Chambre civile",
    stage: "instruction",
    responsible: "Maître Amine",
    nextAction: "Déposer conclusions",
    nextDate: "2026-07-28",
    status: "open",
    urgency: "high",
  },
  {
    id: "SOC-2026-0412",
    ref: "SOC-2026-0412",
    title: "Rupture de contrat commercial",
    parties: "Société Atlas Import c/ Karim Benali",
    clientId: "c2",
    clientName: "Société Atlas Import",
    category: "commercial",
    court: "TPI Casablanca — Chambre commerciale",
    stage: "plaidoirie",
    responsible: "Maître Amine",
    nextAction: "Audience de plaidoirie",
    nextDate: "2026-07-28",
    status: "open",
    urgency: "medium",
  },
  {
    id: "COM-2025-0876",
    ref: "COM-2025-0876",
    title: "Appel — litige de transport",
    parties: "Delta SARL c/ Société Nord Invest",
    clientId: "c3",
    clientName: "Marhaba Logistics",
    category: "commercial",
    court: "Cour d’Appel de Casablanca",
    stage: "plaidoirie",
    responsible: "Maître Amine",
    nextAction: "Audience",
    nextDate: "2026-07-28",
    status: "open",
    urgency: "medium",
  },
  {
    id: "COM-2026-0219",
    ref: "COM-2026-0219",
    title: "Recouvrement de créance",
    parties: "Marhaba Logistics c/ TransMed SARL",
    clientId: "c3",
    clientName: "Marhaba Logistics",
    category: "commercial",
    court: "TPI Casablanca — Chambre commerciale",
    stage: "instruction",
    responsible: "Maître Amine",
    nextAction: "Déposer mémoire en défense",
    nextDate: "2026-07-29",
    status: "open",
    urgency: "high",
  },
  {
    id: "FAM-2026-0051",
    ref: "FAM-2026-0051",
    title: "Procédure de divorce par consentement",
    parties: "M. et Mme B.",
    clientId: "c6",
    clientName: "M. et Mme B.",
    category: "family",
    court: "Tribunal de la Famille — Casablanca",
    stage: "instruction",
    responsible: "Maître Amine",
    nextAction: "Notifier l’assignation",
    nextDate: "2026-08-01",
    status: "open",
    confidential: true,
    urgency: "medium",
  },
  {
    id: "PEN-2026-0023",
    ref: "PEN-2026-0023",
    title: "Défense pénale — abus de confiance",
    parties: "Ministère Public c/ A. El Idrissi",
    clientId: "c8",
    clientName: "A. El Idrissi",
    category: "penal",
    court: "TPI Casablanca — Chambre pénale",
    stage: "instruction",
    responsible: "Maître Amine",
    nextAction: "Préparer plaidoirie",
    nextDate: "2026-08-03",
    status: "open",
    confidential: true,
    urgency: "high",
  },
  {
    id: "SOC-2025-0677",
    ref: "SOC-2025-0677",
    title: "Prestation de services — litige",
    parties: "TechNova SARL c/ Global Retail",
    clientId: "c7",
    clientName: "TechNova SARL",
    category: "commercial",
    court: "TPI Casablanca — Chambre commerciale",
    stage: "délibéré",
    responsible: "Maître Amine",
    nextAction: "Attente délibéré",
    nextDate: "2026-08-15",
    status: "pending",
    urgency: "low",
  },
  {
    id: "CON-2026-0188",
    ref: "CON-2026-0188",
    title: "Contentieux de construction",
    parties: "Bâtir Plus SARL c/ Résidence Al Wafa",
    clientId: "c9",
    clientName: "Bâtir Plus SARL",
    category: "civil",
    court: "TPI Casablanca — Chambre civile",
    stage: "instruction",
    responsible: "Maître Amine",
    nextAction: "Rendez-vous expertise",
    nextDate: "2026-08-10",
    status: "open",
    urgency: "low",
  },
];

export const documents: DocumentRow[] = [
  {
    id: "doc1",
    name: "Conclusions v3.pdf",
    dossierRef: "CIV-2026-0135",
    source: "cabinet",
    version: "v3",
    uploadedAt: "27 juil. 2026",
  },
  {
    id: "doc2",
    name: "Signification huissier.pdf",
    dossierRef: "CIV-2026-0135",
    source: "court",
    version: "v1",
    uploadedAt: "20 juil. 2026",
  },
  {
    id: "doc3",
    name: "Contrat commercial signé.pdf",
    dossierRef: "SOC-2026-0412",
    source: "client",
    version: "v1",
    uploadedAt: "15 juil. 2026",
  },
  {
    id: "doc4",
    name: "Mémoire en défense — brouillon.docx",
    dossierRef: "COM-2026-0219",
    source: "cabinet",
    version: "v2",
    uploadedAt: "26 juil. 2026",
  },
  {
    id: "doc5",
    name: "Réponse partie adverse.pdf",
    dossierRef: "COM-2025-0876",
    source: "adverse",
    version: "v1",
    uploadedAt: "22 juil. 2026",
  },
  {
    id: "doc6",
    name: "Note interne — stratégie.md",
    dossierRef: "PEN-2026-0023",
    source: "internal",
    version: "v1",
    uploadedAt: "18 juil. 2026",
  },
  {
    id: "doc7",
    name: "Convocation à audience.pdf",
    dossierRef: "FAM-2026-0051",
    source: "court",
    version: "v1",
    uploadedAt: "10 juil. 2026",
  },
];

export const team: TeamMember[] = [
  {
    id: "u1",
    name: "Maître Amine",
    role: "Avocat associé",
    status: "active",
    access: "all",
    permissions: { finances: true, team: true, settings: true, delete: true },
    dossierCount: 24,
  },
  {
    id: "u2",
    name: "Maître Sofia",
    role: "Avocate collaboratrice",
    status: "active",
    access: "allExcept",
    permissions: { finances: false, team: false, settings: false, delete: false },
    dossierCount: 12,
  },
  {
    id: "u3",
    name: "Assistante Salma",
    role: "Assistante juridique",
    status: "active",
    access: "assigned",
    permissions: { finances: false, team: false, settings: false, delete: false },
    dossierCount: 8,
  },
  {
    id: "u4",
    name: "Stagiaire Younes",
    role: "Stagiaire",
    status: "active",
    access: "selected",
    permissions: { finances: false, team: false, settings: false, delete: false },
    dossierCount: 3,
  },
  {
    id: "u5",
    name: "Secrétaire Nadia",
    role: "Secrétariat",
    status: "active",
    access: "assigned",
    permissions: { finances: false, team: false, settings: false, delete: false },
    dossierCount: 6,
  },
];

export function dossierById(id: string): Dossier | undefined {
  return dossiers.find((d) => d.id === id);
}

export function partiesForDossier(id: string): Party[] {
  const map: Record<string, Party[]> = {
    "CIV-2026-0135": [
      {
        id: "p1",
        role: "Demandeur (notre client)",
        name: "Fatima Zahra El Amrani",
        represented: true,
      },
      { id: "p2", role: "Défendeur", name: "Banque Al Amal", represented: false },
      { id: "p3", role: "Conseil adverse", name: "Cabinet Berrada", represented: false },
    ],
    "SOC-2026-0412": [
      {
        id: "p1",
        role: "Demandeur (notre client)",
        name: "Société Atlas Import",
        represented: true,
      },
      { id: "p2", role: "Défendeur", name: "Karim Benali", represented: false },
    ],
  };
  return (
    map[id] ?? [
      { id: "p1", role: "Notre client", name: "—", represented: true },
      { id: "p2", role: "Partie adverse", name: "—", represented: false },
    ]
  );
}

export function timelineForDossier(_id: string) {
  return [
    { id: "e1", date: "27 juil. 2026", label: "Dépôt de conclusions au greffe" },
    { id: "e2", date: "20 juil. 2026", label: "Réception d’une pièce du tribunal" },
    { id: "e3", date: "12 juil. 2026", label: "Audience de mise en état — renvoi" },
    { id: "e4", date: "1 juil. 2026", label: "Assignation notifiée" },
    { id: "e5", date: "20 juin 2026", label: "Ouverture du dossier" },
  ];
}
