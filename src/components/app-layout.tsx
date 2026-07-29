import { Link, useRouterState } from "@tanstack/react-router";
import {
  Home,
  Users,
  Folder,
  Calendar,
  CheckSquare,
  FileText,
  Wallet,
  UserCog,
  Settings,
  Search,
  Bell,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  MapPin,
  Clock,
  Plus,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { useI18n } from "@/lib/i18n";
import { NewMenu } from "./new-menu";
import { GlobalSearch, useCommandK } from "./global-search";
import { Menu } from "lucide-react";
import { toast } from "sonner";

type NavItem = {
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  labelKey: string;
  soon?: boolean;
};

const NAV: NavItem[] = [
  { to: "/", icon: Home, labelKey: "nav.today" },
  { to: "/clients", icon: Users, labelKey: "nav.clients" },
  { to: "/dossiers", icon: Folder, labelKey: "nav.dossiers" },
  { to: "/calendrier", icon: Calendar, labelKey: "nav.calendar" },
  { to: "/taches", icon: CheckSquare, labelKey: "nav.tasks" },
  { to: "/documents", icon: FileText, labelKey: "nav.documents" },
  { to: "/finances", icon: Wallet, labelKey: "nav.finances", soon: true },
  { to: "/equipe", icon: UserCog, labelKey: "nav.team" },
  { to: "/parametres", icon: Settings, labelKey: "nav.settings" },
];

function BrandMark({ collapsed }: { collapsed: boolean }) {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-3 px-4 py-5">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-gold/15 text-gold ring-1 ring-gold/30">
        <span className="text-display text-lg leading-none">A</span>
      </div>
      {!collapsed && (
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-navy-foreground">
            {t("app.brand")}
          </div>
          <div className="truncate text-xs text-navy-muted">{t("app.brand.sub")}</div>
        </div>
      )}
    </div>
  );
}

function SidebarNav({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const { t } = useI18n();
  const router = useRouterState({ select: (s) => s.location.pathname });

  const isActive = (to: string) =>
    to === "/" ? router === "/" : router === to || router.startsWith(to + "/");

  return (
    <nav className="flex-1 space-y-0.5 px-2" aria-label={t("nav.primary")}>
      {NAV.map(({ to, icon: Icon, labelKey, soon }) => {
        const active = isActive(to);
        const inner = (
          <>
            <Icon className="h-[18px] w-[18px] shrink-0" />
            {!collapsed && (
              <>
                <span className="truncate">{t(labelKey)}</span>
                {soon && (
                  <span className="ms-auto rounded-full bg-navy-foreground/10 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-navy-muted">
                    {t("nav.soon")}
                  </span>
                )}
              </>
            )}
          </>
        );

        const cls = [
          "group relative flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
          active
            ? "bg-navy-foreground/10 text-navy-foreground before:absolute before:inset-y-1.5 before:start-0 before:w-0.5 before:rounded-full before:bg-gold"
            : "text-navy-muted hover:bg-navy-foreground/5 hover:text-navy-foreground",
          collapsed ? "justify-center" : "",
        ].join(" ");

        if (soon) {
          return (
            <div
              key={to}
              className={cls + " cursor-not-allowed opacity-70"}
              aria-disabled="true"
              title={t(labelKey)}
            >
              {inner}
            </div>
          );
        }
        return (
          <Link
            key={to}
            to={to}
            className={cls}
            onClick={onNavigate}
            title={collapsed ? t(labelKey) : undefined}
          >
            {inner}
          </Link>
        );
      })}
    </nav>
  );
}

function SidebarFooter({ collapsed }: { collapsed: boolean }) {
  const { t } = useI18n();
  if (collapsed) return null;
  return (
    <div className="border-t border-navy-foreground/10 px-4 py-4 text-xs text-navy-muted">
      <div className="flex items-start gap-2">
        <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <div>
          <div className="text-navy-foreground/90">{t("common.date")}</div>
          <div>{t("common.time")}</div>
        </div>
      </div>
      <div className="mt-3 flex items-start gap-2">
        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <div>{t("common.location")}</div>
      </div>
    </div>
  );
}

function TopBar({ onOpenMobileNav }: { onOpenMobileNav: () => void }) {
  const { t, lang, setLang } = useI18n();
  const [newOpen, setNewOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  useCommandK(setSearchOpen);

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-background/85 px-4 backdrop-blur md:px-6">
      <Button
        variant="ghost"
        size="icon"
        className="md:hidden"
        onClick={onOpenMobileNav}
        aria-label={t("nav.menu")}
      >
        <Menu className="h-5 w-5" />
      </Button>

      <div className="relative flex-1 max-w-2xl">
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          aria-label={t("top.searchLabel")}
          aria-keyshortcuts="Control+K Meta+K"
          className="flex h-10 w-full items-center rounded-md border border-border bg-surface ps-10 pe-14 text-start text-sm text-muted-foreground shadow-none transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gold/70"
        >
          <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto h-4 w-4 text-muted-foreground" />
          <span className="truncate">{t("top.search")}</span>
          <kbd className="pointer-events-none absolute inset-y-0 end-3 my-auto hidden h-6 items-center rounded border border-border bg-background px-1.5 text-[11px] font-medium text-muted-foreground md:inline-flex">
            ⌘ K
          </kbd>
        </button>
      </div>

      <GlobalSearch open={searchOpen} onOpenChange={setSearchOpen} />

      <div
        className="hidden items-center gap-1 rounded-md border border-border bg-surface p-0.5 text-sm md:flex"
        role="group"
        aria-label={t("top.language")}
      >
        <button
          onClick={() => setLang("fr")}
          className={
            "rounded px-2.5 py-1 text-xs font-medium transition-colors " +
            (lang === "fr"
              ? "bg-background text-foreground shadow-sm ring-1 ring-border"
              : "text-muted-foreground hover:text-foreground")
          }
          aria-pressed={lang === "fr"}
        >
          FR
        </button>
        <button
          onClick={() => setLang("ar")}
          className={
            "rounded px-2.5 py-1 text-xs font-medium transition-colors " +
            (lang === "ar"
              ? "bg-background text-foreground shadow-sm ring-1 ring-border"
              : "text-muted-foreground hover:text-foreground")
          }
          aria-pressed={lang === "ar"}
        >
          العربية
        </button>
      </div>

      <Button
        variant="ghost"
        size="icon"
        aria-label={t("top.notifications")}
        onClick={() => toast(t("top.notificationsSoon"))}
      >
        <Bell className="h-5 w-5" />
      </Button>

      <Button
        onClick={() => setNewOpen(true)}
        className="hidden bg-gold text-gold-foreground hover:bg-gold/90 md:inline-flex"
      >
        <Plus className="me-1.5 h-4 w-4" /> {t("top.new")}
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            className="flex items-center gap-2 rounded-md p-1 pe-2 hover:bg-accent"
            aria-label={t("top.profileMenu")}
          >
            <Avatar className="h-8 w-8">
              <AvatarFallback className="bg-gold/20 text-xs font-semibold text-gold-foreground">
                MA
              </AvatarFallback>
            </Avatar>
            <span className="hidden text-sm font-medium md:inline">Maître Amine</span>
            <ChevronDown className="hidden h-4 w-4 text-muted-foreground md:inline rtl-flip" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel>Maître Amine</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link to="/parametres">{t("nav.settings")}</Link>
          </DropdownMenuItem>
          <DropdownMenuItem disabled>{t("top.logout")}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <NewMenu open={newOpen} onOpenChange={setNewOpen} />
    </header>
  );
}

export function AppLayout({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { t, dir } = useI18n();

  const sidebarInner = (mobile: boolean) => (
    <div className="flex h-full flex-col bg-navy text-navy-foreground">
      <BrandMark collapsed={!mobile && collapsed} />
      <SidebarNav
        collapsed={!mobile && collapsed}
        onNavigate={mobile ? () => setMobileOpen(false) : undefined}
      />
      <SidebarFooter collapsed={!mobile && collapsed} />
      {!mobile && (
        <button
          onClick={() => setCollapsed((v) => !v)}
          className="flex items-center gap-3 border-t border-navy-foreground/10 px-4 py-3 text-xs text-navy-muted hover:bg-navy-foreground/5 hover:text-navy-foreground"
          aria-label={collapsed ? t("nav.expand") : t("nav.collapse")}
        >
          {collapsed ? (
            <ChevronsRight className="h-4 w-4 rtl-flip" />
          ) : (
            <ChevronsLeft className="h-4 w-4 rtl-flip" />
          )}
          {!collapsed && <span>{t("nav.collapse")}</span>}
        </button>
      )}
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background">
      {/* Desktop sidebar */}
      <aside
        className={
          "sticky top-0 hidden h-screen shrink-0 border-e border-navy/20 md:block transition-[width] duration-200 " +
          (collapsed ? "w-[76px]" : "w-64")
        }
      >
        {sidebarInner(false)}
      </aside>

      {/* Mobile drawer */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetTrigger asChild>
          <span className="sr-only">open</span>
        </SheetTrigger>
        <SheetContent
          side={dir === "rtl" ? "right" : "left"}
          className="w-72 border-0 bg-navy p-0 text-navy-foreground"
        >
          {sidebarInner(true)}
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onOpenMobileNav={() => setMobileOpen(true)} />
        <main className="flex-1 px-4 py-6 md:px-8 md:py-8">{children}</main>
        <footer className="border-t border-border px-4 py-3 text-end text-xs text-muted-foreground md:px-8">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3 w-3" /> {t("common.tzNote")}
          </span>
        </footer>
      </div>
    </div>
  );
}
