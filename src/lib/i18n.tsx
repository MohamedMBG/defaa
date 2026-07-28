import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Lang = "fr" | "ar";

type Dict = Record<string, string>;

const fr: Dict = {
  "app.brand": "Cabinet Al Fajr",
  "app.brand.sub": "Avocats",
  "nav.today": "Aujourd’hui",
  "nav.clients": "Clients",
  "nav.dossiers": "Dossiers",
  "nav.calendar": "Calendrier",
  "nav.tasks": "Tâches",
  "nav.documents": "Documents",
  "nav.finances": "Finances",
  "nav.team": "Équipe",
  "nav.settings": "Paramètres",
  "nav.soon": "Bientôt",
  "nav.collapse": "Réduire le menu",
  "nav.expand": "Développer le menu",

  "top.search": "Rechercher un client, CIN/ICE, dossier ou référence de tribunal…",
  "top.notifications": "Notifications",
  "top.new": "Nouveau",

  "today.greeting": "Bonjour Maître",
  "today.subtitle": "Voici ce qui requiert votre attention aujourd’hui.",
  "today.hearings": "Audiences aujourd’hui",
  "today.deadlines": "Échéances urgentes",
  "today.next": "Prochaines actions",
  "today.recent": "Récemment ouverts",
  "today.viewAll": "Voir tout",
  "today.viewCalendar": "Voir le calendrier",
  "today.viewTasks": "Voir toutes les tâches",
  "today.empty.hearings": "Aucune audience prévue.",
  "today.empty.deadlines": "Aucune échéance urgente.",
  "today.empty.next": "Aucune action planifiée.",

  "new.title": "Que souhaitez-vous créer ?",
  "new.client": "Nouveau client",
  "new.dossier": "Nouveau dossier",
  "new.hearing": "Nouvelle audience",
  "new.task": "Ajouter une tâche",
  "new.document": "Téléverser un document",

  "status.scheduled": "Prévue",
  "status.confirmed": "Confirmée",
  "status.late": "En retard",
  "status.due": "À échéance",
  "status.open": "Ouvert",
  "status.closed": "Clôturé",
  "status.pending": "En cours",
  "status.active": "Actif",
  "status.inactive": "Inactif",

  "priority.high": "Haute",
  "priority.medium": "Moyenne",
  "priority.low": "Basse",

  "clients.title": "Clients",
  "clients.subtitle": "Personnes et organisations suivies par le cabinet.",
  "clients.add": "Ajouter un client",
  "clients.search": "Rechercher un client…",
  "clients.col.name": "Nom",
  "clients.col.type": "Type",
  "clients.col.contact": "Contact",
  "clients.col.dossiers": "Dossiers",
  "clients.col.balance": "Solde",
  "clients.col.status": "Statut",
  "clients.type.individual": "Particulier",
  "clients.type.organization": "Organisation",
  "clients.dialog.title": "Nouveau client",
  "clients.dialog.desc": "Créez une fiche client. Les champs marqués * sont requis.",
  "clients.field.name": "Nom complet ou raison sociale",
  "clients.field.type": "Type",
  "clients.field.phone": "Téléphone",
  "clients.field.email": "E-mail",
  "clients.field.language": "Langue préférée",
  "clients.toast.created": "Client ajouté à la liste locale.",

  "dossiers.title": "Dossiers",
  "dossiers.subtitle": "Ensemble des affaires suivies par le cabinet.",
  "dossiers.search": "Rechercher par référence, partie, tribunal…",
  "dossiers.filter.all": "Tous",
  "dossiers.filter.civil": "Civil",
  "dossiers.filter.commercial": "Commercial",
  "dossiers.filter.penal": "Pénal",
  "dossiers.filter.family": "Famille",
  "dossiers.col.ref": "Référence",
  "dossiers.col.title": "Titre / Parties",
  "dossiers.col.client": "Client",
  "dossiers.col.court": "Tribunal",
  "dossiers.col.stage": "Étape",
  "dossiers.col.responsible": "Responsable",
  "dossiers.col.next": "Prochaine échéance",
  "dossiers.col.status": "Statut",
  "dossiers.empty": "Aucun dossier ne correspond à votre recherche.",

  "dossier.tab.overview": "Vue d’ensemble",
  "dossier.tab.timeline": "Chronologie",
  "dossier.tab.documents": "Documents",
  "dossier.tab.hearings": "Audiences",
  "dossier.tab.tasks": "Tâches",
  "dossier.tab.parties": "Parties",
  "dossier.confidential": "Confidentiel",
  "dossier.court": "Tribunal",
  "dossier.responsible": "Responsable",
  "dossier.stage": "Étape",
  "dossier.nextHearing": "Prochaine audience",
  "dossier.nextAction": "Prochaine action",
  "dossier.urgency": "Urgence",
  "dossier.overview.lastEvent": "Dernier événement",
  "dossier.overview.deadlines": "Échéances",
  "dossier.overview.missingDocs": "Documents manquants",
  "dossier.overview.timeline": "Activité récente",
  "dossier.recordOutcome": "Enregistrer le résultat d’audience",
  "dossier.outcome.step1": "Résultat de l’audience",
  "dossier.outcome.step2": "Prochaine date / action",
  "dossier.outcome.step3": "Confirmation",
  "dossier.outcome.saved": "Résultat enregistré (localement).",

  "calendar.title": "Calendrier",
  "calendar.subtitle": "Audiences, échéances et rendez-vous à venir.",
  "calendar.view.week": "Semaine",
  "calendar.view.list": "Liste",

  "tasks.title": "Tâches",
  "tasks.subtitle": "Ce qui doit être fait, par vous ou par l’équipe.",
  "tasks.group.late": "En retard",
  "tasks.group.today": "Aujourd’hui",
  "tasks.group.upcoming": "À venir",
  "tasks.filter.all": "Toute l’équipe",

  "documents.title": "Documents",
  "documents.subtitle": "Pièces reçues, produites, ou en préparation.",
  "documents.upload": "Téléverser un document",
  "documents.col.name": "Document",
  "documents.col.dossier": "Dossier",
  "documents.col.source": "Source",
  "documents.col.status": "Version",
  "documents.col.date": "Téléversé",
  "documents.source.cabinet": "Cabinet",
  "documents.source.adverse": "Partie adverse",
  "documents.source.court": "Tribunal",
  "documents.source.client": "Client",
  "documents.source.internal": "Interne",
  "documents.dialog.title": "Téléverser un document",
  "documents.dialog.desc": "Simulation locale — aucun fichier n’est réellement envoyé.",

  "team.title": "Équipe",
  "team.subtitle": "Membres du cabinet et accès aux dossiers.",
  "team.col.name": "Membre",
  "team.col.role": "Rôle",
  "team.col.status": "Compte",
  "team.col.access": "Accès dossiers",
  "team.col.permissions": "Permissions",
  "team.access.all": "Tous les dossiers",
  "team.access.assigned": "Assignés uniquement",
  "team.access.selected": "Sélection de dossiers",
  "team.access.allExcept": "Tous sauf restreints",
  "team.panel.title": "Détails du membre",
  "team.panel.access": "Mode d’accès aux dossiers",
  "team.panel.permissions": "Permissions fonctionnelles",
  "team.panel.note":
    "Les dossiers marqués confidentiels ou restreints sont masqués aux membres non autorisés. Ceci est une démonstration visuelle — aucune règle d’autorisation n’est appliquée.",

  "settings.title": "Paramètres",
  "settings.subtitle": "Préférences du cabinet et de votre compte.",
  "settings.identity": "Identité du cabinet",
  "settings.identity.name": "Nom du cabinet",
  "settings.identity.address": "Adresse",
  "settings.identity.ice": "ICE",
  "settings.locale": "Langue et fuseau",
  "settings.locale.lang": "Langue de l’interface",
  "settings.locale.tz": "Fuseau horaire",
  "settings.notif": "Notifications",
  "settings.notif.email": "Rappels d’audience par e-mail",
  "settings.notif.deadline": "Alerte 48 h avant une échéance",
  "settings.notif.assignment": "Notification quand un dossier m’est assigné",
  "settings.save": "Enregistrer les préférences",
  "settings.saved": "Préférences enregistrées (localement).",

  "common.cancel": "Annuler",
  "common.save": "Enregistrer",
  "common.next": "Suivant",
  "common.back": "Retour",
  "common.confirm": "Confirmer",
  "common.close": "Fermer",
  "common.optional": "facultatif",
  "common.required": "requis",
  "common.tzNote": "Les heures sont affichées en Africa/Casablanca.",
  "common.date": "28 juillet 2026",
  "common.location": "Casablanca, Maroc",
};

const ar: Dict = {
  "app.brand": "مكتب الفجر",
  "app.brand.sub": "محامون",
  "nav.today": "اليوم",
  "nav.clients": "الموكلون",
  "nav.dossiers": "الملفات",
  "nav.calendar": "التقويم",
  "nav.tasks": "المهام",
  "nav.documents": "الوثائق",
  "nav.finances": "المالية",
  "nav.team": "الفريق",
  "nav.settings": "الإعدادات",
  "nav.soon": "قريباً",
  "nav.collapse": "طيّ القائمة",
  "nav.expand": "توسيع القائمة",
  "top.search": "ابحث عن موكل، ملف، أو مرجع محكمة…",
  "top.notifications": "التنبيهات",
  "top.new": "جديد",
  "today.greeting": "صباح الخير أستاذ",
  "today.subtitle": "هذا ما يستدعي انتباهك اليوم.",
  "today.hearings": "جلسات اليوم",
  "today.deadlines": "آجال عاجلة",
  "today.next": "الإجراءات القادمة",
  "today.recent": "فُتحت مؤخراً",
  "today.viewAll": "عرض الكل",
  "today.viewCalendar": "عرض التقويم",
  "today.viewTasks": "كل المهام",
  "today.empty.hearings": "لا توجد جلسات اليوم.",
  "today.empty.deadlines": "لا توجد آجال عاجلة.",
  "today.empty.next": "لا توجد إجراءات مبرمجة.",
  "common.tzNote": "التوقيت المعروض: إفريقيا/الدار البيضاء.",
  "common.date": "28 يوليوز 2026",
  "common.location": "الدار البيضاء، المغرب",
};

const dicts: Record<Lang, Dict> = { fr, ar };

type Ctx = {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: string) => string;
  dir: "ltr" | "rtl";
};

const I18nContext = createContext<Ctx | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("fr");

  useEffect(() => {
    const stored = typeof window !== "undefined" ? window.localStorage.getItem("lang") : null;
    if (stored === "fr" || stored === "ar") setLangState(stored);
  }, []);

  const dir: "ltr" | "rtl" = lang === "ar" ? "rtl" : "ltr";

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.setAttribute("lang", lang);
    document.documentElement.setAttribute("dir", dir);
  }, [lang, dir]);

  const setLang = (l: Lang) => {
    setLangState(l);
    try {
      window.localStorage.setItem("lang", l);
    } catch {
      /* noop */
    }
  };

  const t = (key: string): string => dicts[lang][key] ?? dicts.fr[key] ?? key;

  return <I18nContext.Provider value={{ lang, setLang, t, dir }}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within I18nProvider");
  return ctx;
}
