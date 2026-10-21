import { Link, useRouterState } from "@tanstack/react-router";
import {
  Home,
  Users,
  Folder,
  Calendar,
  CheckSquare,
  FileText,
  Send,
  UserCog,
  Settings,
  Search,
  Bell,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  Clock,
  Plus,
  LogOut,
  Bot,
  WalletCards,
  BarChart3,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { useSession } from "@/hooks/use-session";
import { NewMenu } from "./new-menu";
import { GlobalSearch, useCommandK } from "./global-search";
import { DefaaMark } from "./brand";
import { Menu } from "lucide-react";
import { listNotifications, setNotificationRead } from "@/lib/api/notifications";
import { can } from "@/lib/session";
import { LicenseBanner } from "./license-panel";
import { QuickCreateButton, QuickCreateDialogs } from "./sidebar-quick-create";
import { quickCreateFor, type QuickCreateKind } from "@/lib/quick-create";

type NavItem = {
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  labelKey: string;
  permission?: Parameters<typeof can>[0];
  permissions?: Parameters<typeof can>[0][];
  /** Other path prefixes under which this entry is the active section. */
  activePaths?: string[];
  /** Where the entry leads instead when the member lacks `fallback.unless`. */
  fallback?: { unless: Parameters<typeof can>[0]; to: string };
  children?: NavItem[];
};

/**
 * Sidebar sections. The two legacy procedure modules remain reachable by their
 * old URLs, while the daily entry point is one unified request workspace.
 */
const NAV_WORK: NavItem[] = [
  { to: "/", icon: Home, labelKey: "nav.dashboard" },
  // الموكلون والأطراف: one screen over the party identities, marking the ones
  // the cabinet represents. A client card (`/clients/:id`) belongs to it too. A
  // member who sees clients but not the party register keeps the clients list.
  {
    to: "/parties",
    icon: Users,
    labelKey: "nav.clientsAndParties",
    permissions: ["party.view", "client.view"],
    activePaths: ["/clients"],
    fallback: { unless: "party.view", to: "/clients" },
  },
  {
    to: "/dossiers",
    icon: Folder,
    labelKey: "nav.dossiers",
    activePaths: ["/reports"],
    children: [
      { to: "/reports", icon: BarChart3, labelKey: "nav.reports", permission: "report.view" },
    ],
  },
  { to: "/calendrier", icon: Calendar, labelKey: "nav.calendar" },
  { to: "/taches", icon: CheckSquare, labelKey: "nav.tasks" },
  { to: "/documents", icon: FileText, labelKey: "nav.documents" },
  {
    to: "/procedural-documents",
    icon: Send,
    labelKey: "nav.proceduralDocuments",
    permissions: ["procedural_document.view", "notification_file.view", "enforcement.view"],
  },
  { to: "/legal-assistant", icon: Bot, labelKey: "nav.legalAssistant" },
  { to: "/finances", icon: WalletCards, labelKey: "nav.finance" },
];

const NAV_OFFICE: NavItem[] = [{ to: "/equipe", icon: UserCog, labelKey: "nav.assistants" }];

const NAV_SYSTEM: NavItem[] = [{ to: "/parametres", icon: Settings, labelKey: "nav.settings" }];

/** First letter of each of the first two words, e.g. "أحمد المرابط" -> "أم". */
function initialsFor(displayName: string): string {
  return displayName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("");
}

function BrandMark({ collapsed }: { collapsed: boolean }) {
  return (
    <div className={collapsed ? "flex items-center justify-center px-4 py-6" : "px-6 py-6"}>
      <div className={collapsed ? "flex h-12 w-12 items-center justify-center" : "block"}>
        <DefaaMark
          className={
            collapsed
              ? "h-12 w-12 shrink-0 object-cover"
              : "block h-auto max-h-[132px] w-full object-contain"
          }
        />
      </div>
    </div>
  );
}

function NavList({
  items,
  collapsed,
  onNavigate,
  onQuickCreate,
}: {
  items: NavItem[];
  collapsed: boolean;
  onNavigate?: () => void;
  /** Present on the work sections; opens the active section's create flow. */
  onQuickCreate?: (kind: QuickCreateKind) => void;
}) {
  const { t } = useI18n();
  const router = useRouterState({ select: (s) => s.location.pathname });

  const isActive = (to: string) =>
    to === "/" ? router === "/" : router === to || router.startsWith(to + "/");

  return (
    <>
      {items
        .filter(
          (item) =>
            (!item.permission || can(item.permission)) &&
            (!item.permissions || item.permissions.some((permission) => can(permission))),
        )
        .map(({ to: primaryTo, icon: Icon, labelKey, activePaths, fallback, children }) => {
          const to = fallback && !can(fallback.unless) ? fallback.to : primaryTo;
          const active = [to, ...(activePaths ?? [])].some(isActive);
          // The green «+» appears only on the section the member is in, and only
          // when that section has a create flow they are permitted to use.
          const quickCreate = isActive(to) && onQuickCreate ? quickCreateFor(to) : null;
          const cls = [
            "group relative flex items-center gap-3 rounded-md px-3 py-3 text-sm transition-colors",
            active
              ? "bg-sidebar-active text-sidebar-active-foreground"
              : "text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-foreground",
            collapsed ? "justify-center" : "",
            quickCreate && !collapsed ? "pe-12" : "",
          ].join(" ");

          const link = (
            <Link
              key={to}
              to={to}
              className={cls}
              onClick={onNavigate}
              title={collapsed ? t(labelKey) : undefined}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" />
              {!collapsed && <span className="truncate">{t(labelKey)}</span>}
            </Link>
          );

          const childLinks = children
            ?.filter((child) => !child.permission || can(child.permission))
            .map((child) => {
              const ChildIcon = child.icon;
              return (
                <Link
                  key={child.to}
                  to={child.to}
                  onClick={onNavigate}
                  title={collapsed ? t(child.labelKey) : undefined}
                  className={[
                    "flex items-center gap-3 rounded-md py-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                    collapsed ? "justify-center px-3" : "ps-10 pe-3",
                    isActive(child.to)
                      ? "bg-sidebar-active text-sidebar-active-foreground"
                      : "text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-foreground",
                  ].join(" ")}
                >
                  <ChildIcon className="h-4 w-4 shrink-0" />
                  {!collapsed && <span className="truncate">{t(child.labelKey)}</span>}
                </Link>
              );
            });

          if (!quickCreate || !onQuickCreate)
            return (
              <div key={to}>
                {link}
                {childLinks}
              </div>
            );

          // A sibling of the link, never nested inside the <a>: pressing it opens
          // the dialog without navigating. Expanded, it sits at the row's end;
          // collapsed, it drops beneath the icon so both stay full-size targets.
          return (
            <div key={to}>
              <div className={collapsed ? "flex flex-col" : "relative"}>
                {link}
                <QuickCreateButton
                  kind={quickCreate}
                  collapsed={collapsed}
                  onClick={() => {
                    onNavigate?.();
                    onQuickCreate(quickCreate);
                  }}
                />
              </div>
              {childLinks}
            </div>
          );
        })}
    </>
  );
}

function SidebarNav({
  collapsed,
  onNavigate,
  onQuickCreate,
}: {
  collapsed: boolean;
  onNavigate?: () => void;
  onQuickCreate?: (kind: QuickCreateKind) => void;
}) {
  const { t } = useI18n();

  return (
    <nav className="min-h-0 flex-1 overflow-y-auto px-4" aria-label={t("nav.primary")}>
      <div className="space-y-1">
        <NavList
          items={NAV_WORK}
          collapsed={collapsed}
          onNavigate={onNavigate}
          onQuickCreate={onQuickCreate}
        />
      </div>
      <div className="my-6 border-t border-sidebar-border" />
      <div className="space-y-1">
        <NavList items={NAV_OFFICE} collapsed={collapsed} onNavigate={onNavigate} />
      </div>
    </nav>
  );
}

function SidebarFooter({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const { t } = useI18n();
  const { logout, isLoggingOut } = useSession();
  return (
    <div className="shrink-0 border-t border-sidebar-border pt-6">
      <div className="space-y-1 px-4">
        <NavList items={NAV_SYSTEM} collapsed={collapsed} onNavigate={onNavigate} />
        <button
          type="button"
          onClick={() => {
            onNavigate?.();
            logout();
          }}
          disabled={isLoggingOut}
          title={collapsed ? t("top.logout") : undefined}
          className={[
            "flex w-full items-center gap-3 rounded-md px-3 py-3 text-sm text-sidebar-muted transition-colors hover:bg-sidebar-hover hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
            collapsed ? "justify-center" : "",
          ].join(" ")}
        >
          <LogOut className="h-[18px] w-[18px] shrink-0 rtl-flip" />
          {!collapsed && <span>{t("top.logout")}</span>}
        </button>
      </div>
      <div className="h-6" />
    </div>
  );
}

function TopBar({ onOpenMobileNav }: { onOpenMobileNav: () => void }) {
  const { t } = useI18n();
  const [newOpen, setNewOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  useCommandK(setSearchOpen);
  const { identity, logout, isLoggingOut } = useSession();
  const memberName = identity?.user.displayName ?? "";
  const queryClient = useQueryClient();
  const notificationsQuery = useQuery({
    queryKey: ["notifications"],
    queryFn: () => listNotifications(),
    enabled: Boolean(identity),
    refetchInterval: 60_000,
  });
  const readMutation = useMutation({
    mutationFn: ({ id, read }: { id: string; read: boolean }) => setNotificationRead(id, read),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["notifications"] }),
  });
  const unreadCount = notificationsQuery.data?.items.filter((item) => !item.readAt).length ?? 0;

  return (
    <header className="app-shell-header sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-border bg-background/85 backdrop-blur md:gap-4 safe-area-inset-top">
      <Button
        variant="ghost"
        size="icon"
        className="md:hidden h-11 w-11"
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
          className="flex h-10 w-full items-center rounded-md border border-border bg-surface ps-10 pe-3 md:pe-14 text-start text-sm text-muted-foreground shadow-none transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring active:bg-accent/50"
        >
          <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto h-4 w-4 text-muted-foreground" />
          <span className="hidden truncate md:inline">{t("top.search")}</span>
          <span className="truncate md:hidden text-xs">{t("top.search")}</span>
          <kbd className="pointer-events-none absolute inset-y-0 end-3 my-auto hidden h-6 items-center rounded border border-border bg-background px-1.5 text-[11px] font-medium text-muted-foreground lg:inline-flex">
            ⌘ K
          </kbd>
        </button>
      </div>

      <GlobalSearch open={searchOpen} onOpenChange={setSearchOpen} />

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("top.notifications")}
            className="relative h-11 w-11"
          >
            <Bell className="h-5 w-5" />
            {unreadCount > 0 && (
              <span className="absolute -end-1 -top-1 min-w-5 rounded-full bg-destructive px-1 text-[10px] leading-5 text-destructive-foreground font-semibold">
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-80 md:w-96 max-h-80 overflow-y-auto">
          <DropdownMenuLabel>{t("top.notifications")}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {notificationsQuery.isPending && (
            <div className="px-3 py-4 text-sm text-muted-foreground">
              {t("notifications.loading")}
            </div>
          )}
          {notificationsQuery.isError && (
            <div className="px-3 py-4 text-sm text-destructive">{t("notifications.error")}</div>
          )}
          {notificationsQuery.isSuccess && notificationsQuery.data.items.length === 0 && (
            <div className="px-3 py-4 text-sm text-muted-foreground">
              {t("notifications.empty")}
            </div>
          )}
          {notificationsQuery.data?.items.map((notification) => (
            <DropdownMenuItem
              key={notification.id}
              className="items-start gap-2 py-3"
              onClick={() =>
                !notification.readAt && readMutation.mutate({ id: notification.id, read: true })
              }
            >
              <span className={notification.readAt ? "min-w-0" : "min-w-0 font-semibold"}>
                <span className="block truncate">{notification.title}</span>
                {notification.body && (
                  <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                    {notification.body}
                  </span>
                )}
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <Button
        onClick={() => setNewOpen(true)}
        className="hidden bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 md:inline-flex h-10"
        size="sm"
      >
        <Plus className="me-1.5 h-4 w-4" /> {t("top.new")}
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            className="flex items-center gap-2 rounded-md p-1 pe-2 hover:bg-accent transition-colors h-11 px-2 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            aria-label={t("top.profileMenu")}
          >
            <Avatar className="h-8 w-8 shrink-0">
              <AvatarFallback className="bg-navy/8 text-xs font-semibold text-navy">
                {initialsFor(memberName)}
              </AvatarFallback>
            </Avatar>
            <span className="hidden text-sm font-medium md:inline truncate max-w-[120px]">
              {memberName}
            </span>
            <ChevronDown className="hidden h-4 w-4 text-muted-foreground md:inline shrink-0 rtl-flip" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel>{memberName}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link to="/parametres">{t("nav.settings")}</Link>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => logout()} disabled={isLoggingOut}>
            {t("top.logout")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <NewMenu open={newOpen} onOpenChange={setNewOpen} />
    </header>
  );
}

export function AppLayout({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [quickCreate, setQuickCreate] = useState<QuickCreateKind | null>(null);
  const { t, dir } = useI18n();

  const sidebarInner = (mobile: boolean) => (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <BrandMark collapsed={!mobile && collapsed} />
      <SidebarNav
        collapsed={!mobile && collapsed}
        onNavigate={mobile ? () => setMobileOpen(false) : undefined}
        onQuickCreate={setQuickCreate}
      />
      <SidebarFooter
        collapsed={!mobile && collapsed}
        onNavigate={mobile ? () => setMobileOpen(false) : undefined}
      />
      {!mobile && (
        <button
          onClick={() => setCollapsed((v) => !v)}
          className="flex items-center gap-3 border-t border-sidebar-border px-4 py-6 text-xs text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-foreground"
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
          "sticky top-0 hidden h-screen shrink-0 border-e border-sidebar-border md:block transition-[width] duration-200 " +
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
          className="w-64 sm:w-72 border-0 bg-sidebar p-0 text-sidebar-foreground overflow-y-auto"
        >
          {sidebarInner(true)}
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onOpenMobileNav={() => setMobileOpen(true)} />
        <main className="app-shell-main flex-1 overflow-x-hidden bg-workspace safe-area-inset-bottom">
          <LicenseBanner />
          {children}
        </main>
        <footer className="app-shell-footer border-t border-border py-4 text-end text-[11px] text-muted-foreground sm:py-5 sm:text-xs safe-area-inset-bottom">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3 w-3 shrink-0" /> {t("common.tzNote")}
          </span>
        </footer>
      </div>

      <QuickCreateDialogs kind={quickCreate} onClose={() => setQuickCreate(null)} />
    </div>
  );
}
