"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import { useTelegram } from "@/hooks/useTelegram";
import { useAuth } from "@/hooks/useAuth";
import { useToast, ToastContainer } from "@/components/ui/Toast";
import BottomNav, { type NavTab } from "@/components/ui/BottomNav";
import LoadingScreen from "@/components/screens/LoadingScreen";
import RegisterScreen from "@/components/screens/RegisterScreen";
import LoginScreen from "@/components/screens/LoginScreen";
import HomeScreen from "@/components/screens/HomeScreen";
import VerifyPaymentScreen from "@/components/screens/VerifyPaymentScreen";
import AccountsScreen from "@/components/screens/AccountsScreen";
import CashiersScreen from "@/components/screens/CashiersScreen";
import ProfileScreen from "@/components/screens/ProfileScreen";
import SupportScreen from "@/components/screens/SupportScreen";
import PlansScreen from "@/components/screens/PlansScreen";
import ReportsScreen from "@/components/screens/ReportsScreen";
import { miniappLink, type UserProfile } from "@/lib/api";

export default function MiniAppPage() {
  const { tg, ready } = useTelegram();
  const { screen, setScreen, user, setUser, saveToken, logout } = useAuth();
  const { toasts, show: showToast, remove: removeToast } = useToast();

  const isAdmin = user
    ? (user.isAdmin ?? (user.role === "OWNER" || user.role === "MANAGER" || user.role === "ADMIN"))
    : false;
  // Make Verify Payment page always the first open page so users can verify immediately
  const rootTab: NavTab = "verify";

  // Derive active tab cleanly without synchronous setState in useEffect
  const [selectedTab, setSelectedTab] = useState<NavTab | null>(null);
  const activeTab: NavTab =
    selectedTab && (isAdmin || selectedTab === "verify" || selectedTab === "profile" || selectedTab === "support")
      ? selectedTab
      : rootTab;
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [prefillPhone, setPrefillPhone] = useState<string>("");
  const [showBranchSetupPrompt, setShowBranchSetupPrompt] = useState(false);
  const [profileSection, setProfileSection] = useState<"account" | "branches" | "pricing">("account");
  const navHistoryRef = useRef<NavTab[]>([]);
  const activeTabRef = useRef<NavTab>(activeTab);
  const handlingPopRef = useRef(false);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  const navigateTab = useCallback(
    (nextTab: NavTab, isBack = false) => {
      const current = activeTabRef.current;
      if (!isBack) {
        if (nextTab === rootTab) {
          navHistoryRef.current = [];
        } else if (current !== nextTab) {
          if (navHistoryRef.current[navHistoryRef.current.length - 1] !== current) {
            navHistoryRef.current.push(current);
          }
          if (!handlingPopRef.current) {
            try {
              window.history.pushState({ cfTab: nextTab }, "");
            } catch {}
          }
        }
      }
      setSelectedTab(nextTab);
    },
    [rootTab]
  );

  const handleGoBack = useCallback(() => {
    const prev = navHistoryRef.current.pop();
    const target = prev ?? (activeTabRef.current !== rootTab ? rootTab : null);
    if (target) {
      navigateTab(target, true);
    }
  }, [navigateTab, rootTab]);

  // Keep Telegram WebApp BackButton & browser popstate working reliably across screens
  useEffect(() => {
    if (screen !== "app" || !user) {
      try { tg?.BackButton?.hide(); } catch {}
      return;
    }

    // LiveReceiptScanner owns BackButton while fullscreen camera overlay is mounted
    if (isScannerOpen) return;

    const canGoBack = activeTab !== rootTab;

    const onBackAction = () => {
      handleGoBack();
    };
    const onPopState = () => {
      if (activeTabRef.current !== rootTab || navHistoryRef.current.length > 0) {
        handlingPopRef.current = true;
        handleGoBack();
        handlingPopRef.current = false;
      }
    };

    window.addEventListener("popstate", onPopState);
    if (tg?.BackButton) {
      try {
        if (canGoBack) {
          tg.BackButton.show();
          tg.BackButton.onClick(onBackAction);
        } else {
          tg.BackButton.hide();
        }
      } catch {}
    }

    return () => {
      window.removeEventListener("popstate", onPopState);
      try {
        tg?.BackButton?.offClick?.(onBackAction);
      } catch {}
    };
  }, [activeTab, handleGoBack, isScannerOpen, rootTab, screen, tg, user]);

  // Scroll to top on screen/tab transition
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [screen, activeTab]);

  function handleAuthSuccess(
    token: string,
    profile: UserProfile,
    isCashier?: boolean,
    isNewRegistration = false
  ) {
    if (typeof window !== "undefined") {
      localStorage.removeItem("manual_logout");
      localStorage.removeItem("cf_logged_out");
    }
    saveToken(token);
    setUser(profile);
    navHistoryRef.current = [];
    // Always start on verify screen for fast payment verification
    setProfileSection("account");
    setSelectedTab("verify");
    setScreen("app");
    if (isNewRegistration && profile.needsBranchSetup) {
      setShowBranchSetupPrompt(true);
    }

    // Automatically link Telegram account for non-cashier users if inside Telegram
    const isCashierUser = Boolean(isCashier) || profile.role === "CASHIER";
    const initData = typeof window !== "undefined" ? (window.Telegram?.WebApp?.initData || "") : "";
    if (initData && !isCashierUser) {
      miniappLink(initData).catch((err: unknown) => {
        console.warn("Could not link Telegram account:", (err as Error)?.message);
      });
    }
  }

  function handleLogout() {
    navHistoryRef.current = [];
    setSelectedTab(null);
    logout();
  }

  const handleBranchCountChange = useCallback(
    (newCount: number) => {
      setUser((prev) => {
        if (!prev || prev.branchCount === newCount) return prev;
        return { ...prev, branchCount: newCount };
      });
    },
    [setUser]
  );

  // Telegram SDK & initial auth check
  if (!ready || screen === "loading") {
    return <LoadingScreen />;
  }

  if (screen === "register") {
    return (
      <>
        <ToastContainer toasts={toasts} onRemove={removeToast} />
        <RegisterScreen
          initialPhone={prefillPhone}
          onSuccess={(token, profile) => handleAuthSuccess(token, profile, false, true)}
          onGoLogin={() => setScreen("login")}
          showToast={showToast}
        />
      </>
    );
  }

  if (screen === "login") {
    return (
      <>
        <ToastContainer toasts={toasts} onRemove={removeToast} />
        <LoginScreen
          onSuccess={handleAuthSuccess}
          onGoRegister={(phone?: string) => {
            if (phone) setPrefillPhone(phone);
            setScreen("register");
          }}
          showToast={showToast}
        />
      </>
    );
  }

  // Authenticated "app" view
  if (!user) {
    return <LoadingScreen />;
  }

  return (
    <>
      <ToastContainer toasts={toasts} onRemove={removeToast} />

      {/* Admin Home Dashboard */}
      {activeTab === "home" && (
        isAdmin ? (
          <HomeScreen
            user={user}
            onNavigate={(tab) => {
              navigateTab(tab);
            }}
          />
        ) : (
          <div className="screen">
            <div className="screen-header">
              <h1 className="screen-title">Admin Dashboard</h1>
            </div>
            <div className="screen-content" style={{ textAlign: "center", padding: "60px 20px" }}>
              <div style={{ fontSize: "48px", marginBottom: "16px" }}>🔒</div>
              <h2 style={{ fontSize: "20px", fontWeight: 700, marginBottom: "8px" }}>Admins Only</h2>
              <p className="text-muted text-sm" style={{ marginBottom: "20px" }}>
                This section is for business admins only. Cashiers can verify payments and view their profile.
              </p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => navigateTab("verify")}
              >
                Go to Verify Payment
              </button>
            </div>
          </div>
        )
      )}

      {/* Verify Payment Screen (Available to both Admin and Cashier) */}
      {activeTab === "verify" && (
        <VerifyPaymentScreen
          user={user}
          showToast={showToast}
          onLogout={handleLogout}
          onBack={isAdmin ? handleGoBack : undefined}
          onOpenPlans={isAdmin ? () => navigateTab("plans") : undefined}
          onScannerOpenChange={setIsScannerOpen}
        />
      )}

      {/* Receiving Accounts (Admin Only) */}
      {activeTab === "accounts" && (
        <AccountsScreen
          user={user}
          showToast={showToast}
        />
      )}

      {/* Cashiers Management (Admin Only) */}
      {activeTab === "cashiers" && (
        <CashiersScreen
          user={user}
          showToast={showToast}
        />
      )}

      {/* Transaction Report (Admin Only) */}
      {activeTab === "reports" && isAdmin && (
        <ReportsScreen
          user={user}
          onBack={handleGoBack}
          showToast={showToast}
        />
      )}

      {/* Plans & Top-Up (Admin Only) */}
      {activeTab === "plans" && isAdmin && (
        <PlansScreen
          user={user}
          onBack={handleGoBack}
          showToast={showToast}
        />
      )}

      {/* Profile (Both Admin and Cashier) */}
      {activeTab === "profile" && (
        <ProfileScreen
          user={user}
          initialSection={profileSection}
          onBranchCountChange={handleBranchCountChange}
          onLogout={handleLogout}
          onNavigate={(tab) => navigateTab(tab)}
          showToast={showToast}
        />
      )}

      {/* Post-Registration Branch Setup Prompt */}
      {showBranchSetupPrompt && isAdmin && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.72)",
            zIndex: 110,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "18px",
          }}
        >
          <div className="card" style={{ width: "100%", maxWidth: "400px", padding: "22px" }}>
            <div style={{ fontSize: "34px", marginBottom: "10px", textAlign: "center" }}>🏪</div>
            <h2 style={{ fontSize: "19px", fontWeight: 800, textAlign: "center", marginBottom: "8px" }}>
              Set Up Your Branches
            </h2>
            <p className="text-muted text-sm" style={{ textAlign: "center", marginBottom: "18px", lineHeight: 1.5 }}>
              You stated your business has{" "}
              <strong>{user.declaredBranchCount ?? user.branchCount ?? 1}</strong>{" "}
              {(user.declaredBranchCount ?? user.branchCount ?? 1) === 1 ? "branch" : "branches"}.
              Set up your branches now or skip and configure them anytime in Profile → Branches.
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setShowBranchSetupPrompt(false);
                  setProfileSection("branches");
                  navigateTab("profile");
                }}
              >
                Set Up Branches Now
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowBranchSetupPrompt(false)}
              >
                Skip for Now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Support & Contact (Both Admin and Cashier) */}
      {activeTab === "support" && (
        <SupportScreen
          onBack={handleGoBack}
          showToast={showToast}
        />
      )}

      {/* Role-aware Bottom Navigation */}
      <BottomNav
        active={activeTab}
        onChange={(tab) => navigateTab(tab)}
        isAdmin={isAdmin}
      />
    </>
  );
}
