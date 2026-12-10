import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  CheckCircle2,
  ClipboardList,
  LogIn,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { StatusBadge } from '../components/ItemCard';
import {
  getCurrentUser,
  getDashboard,
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  subscribeAuth,
  withdrawReport,
} from '../services/api';
import type {
  ClaimAttemptSummary,
  FinderNotification,
  FoundItem,
  MockUser,
} from '../types';

type DashboardTab = 'reports' | 'claims' | 'notifications';

export function FinderDashboard() {
  const [user, setUser] = useState<MockUser | null>(() => getCurrentUser());
  const [activeTab, setActiveTab] = useState<DashboardTab>('reports');

  const [reports, setReports] = useState<FoundItem[]>([]);
  const [claims, setClaims] = useState<ClaimAttemptSummary[]>([]);
  const [notifications, setNotifications] = useState<FinderNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FoundItem | null>(null);

  useEffect(() => {
    return subscribeAuth((u) => setUser(u));
  }, []);

  const loadAll = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [dash, notifs] = await Promise.all([getDashboard(), getNotifications()]);
      setReports(dash.reports);
      setClaims(dash.claims);
      setNotifications(notifs);
    } catch {
      setError('Unable to load your Finder Dashboard right now.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  if (!user) {
    return (
      <div className="animate-page-enter relative z-10 mx-auto max-w-xl px-4 py-16 text-center sm:px-6">
        <div className="rounded-2xl border border-slate-200/80 bg-white/85 p-8 shadow-sm backdrop-blur-md dark:border-white/10 dark:bg-[#131934]/85 sm:p-10">
          <span className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[#4F7CFF]/15 text-[#4F7CFF] dark:text-[#5EEAD4]">
            <LogIn className="h-7 w-7" aria-hidden="true" />
          </span>
          <h1 className="mt-4 text-2xl font-bold text-slate-900 dark:text-white">
            Sign in to view your Finder Dashboard
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            Track your reports and verified claims, and manage your account notifications.
          </p>
          <Link
            to="/login"
            className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#4F7CFF] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#3F6DF5]"
          >
            <LogIn className="h-4 w-4" aria-hidden="true" />
            <span>Go to Login</span>
          </Link>
        </div>
      </div>
    );
  }

  const unreadCount = notifications.filter((n) => !n.read).length;

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    setBusyId(id);
    try {
      await withdrawReport(id);
      setReports((prev) => prev.filter((r) => r.id !== id));
      setClaims((prev) => prev.filter((c) => c.itemId !== id));
      setNotifications((prev) => prev.filter((n) => n.itemId !== id));
      setDeleteTarget(null);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Unable to withdraw this report.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleRead = async (id: string) => {
    try {
      const next = await markNotificationRead(id);
      setNotifications(next);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Unable to update notifications.');
    }
  };

  const handleMarkAllRead = async () => {
    try {
      const next = await markAllNotificationsRead();
      setNotifications(next);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Unable to update notifications.');
    }
  };

  return (
    <div className="animate-page-enter relative z-10 mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#4F7CFF] dark:text-[#5EEAD4]">
            Signed in as {user.name}
          </p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Finder Dashboard
          </h1>
        </div>
        <Link
          to="/report-found"
          className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#4F7CFF] px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-[#3F6DF5]"
        >
          <PlusCircle className="h-4 w-4" aria-hidden="true" />
          <span>Report Found Item</span>
        </Link>
      </div>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Dashboard sections"
        className="mb-6 inline-flex flex-wrap gap-2 rounded-2xl border border-slate-200/80 bg-white/75 p-1.5 backdrop-blur-md dark:border-white/10 dark:bg-[#131934]/75"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'reports'}
          onClick={() => setActiveTab('reports')}
          className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
            activeTab === 'reports'
              ? 'bg-[#4F7CFF] text-white shadow-sm'
              : 'text-slate-700 hover:bg-slate-100/70 dark:text-slate-200 dark:hover:bg-white/10'
          }`}
        >
          <ClipboardList className="h-4 w-4" aria-hidden="true" />
          <span>My Reports</span>
          <span className="tabular-nums text-xs opacity-85">({reports.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'claims'}
          onClick={() => setActiveTab('claims')}
          className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
            activeTab === 'claims'
              ? 'bg-[#4F7CFF] text-white shadow-sm'
              : 'text-slate-700 hover:bg-slate-100/70 dark:text-slate-200 dark:hover:bg-white/10'
          }`}
        >
          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          <span>My claims</span>
          <span className="tabular-nums text-xs opacity-85">({claims.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'notifications'}
          onClick={() => setActiveTab('notifications')}
          className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
            activeTab === 'notifications'
              ? 'bg-[#4F7CFF] text-white shadow-sm'
              : 'text-slate-700 hover:bg-slate-100/70 dark:text-slate-200 dark:hover:bg-white/10'
          }`}
        >
          <Bell className="h-4 w-4" aria-hidden="true" />
          <span>Notifications</span>
          {unreadCount > 0 && (
            <span className="rounded-full bg-[#FF6B6B] px-2 py-0.5 text-[11px] font-bold text-white tabular-nums">
              {unreadCount}
            </span>
          )}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#FF6B6B]/40 bg-[#FF6B6B]/12 px-5 py-4 text-sm text-[#B91C1C] dark:text-[#FCA5A5]"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#FF6B6B]/40 bg-white/80 px-4 py-1.5 text-xs font-semibold text-slate-900 dark:bg-white/10 dark:text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="h-24 animate-pulse rounded-2xl border border-slate-200/70 bg-white/70 dark:border-white/10 dark:bg-[#131934]/75"
            />
          ))}
        </div>
      ) : (
        <>
          {/* Tab 1: My Reports */}
          {activeTab === 'reports' && (
            <div role="tabpanel" className="space-y-4">
              {reports.length === 0 ? (
                <div className="rounded-2xl border border-slate-200/80 bg-white/80 p-10 text-center backdrop-blur-md dark:border-white/10 dark:bg-[#131934]/80">
                  <p className="text-base font-semibold text-slate-900 dark:text-white">
                    You have not reported any found items yet
                  </p>
                  <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
                    When you publish a found item, you can track its status and handover here.
                  </p>
                  <Link
                    to="/report-found"
                    className="mt-5 inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#4F7CFF] px-5 py-2 text-sm font-semibold text-white"
                  >
                    <PlusCircle className="h-4 w-4" aria-hidden="true" />
                    <span>Report a Found Item</span>
                  </Link>
                </div>
              ) : (
                reports.map((report) => (
                  <div
                    key={report.id}
                    className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white/85 p-5 shadow-sm backdrop-blur-md dark:border-white/10 dark:bg-[#131934]/85 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <Link
                          to={`/item/${report.id}`}
                          className="text-base font-semibold text-slate-900 hover:text-[#4F7CFF] dark:text-white dark:hover:text-[#5EEAD4]"
                        >
                          {report.title}
                        </Link>
                        <StatusBadge status={report.status} />
                      </div>
                      <p className="mt-1 line-clamp-1 text-sm text-slate-600 dark:text-slate-300">
                        {report.vagueDescription}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                        {report.place} · {report.dateDisplay}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {report.status === 'Available' && (
                        <button
                          type="button"
                          disabled={busyId === report.id}
                          onClick={() => setDeleteTarget(report)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#FF6B6B]/40 px-4 py-1.5 text-xs font-semibold text-[#B91C1C] transition-colors hover:bg-[#FF6B6B]/12 disabled:opacity-50 dark:text-[#FF8E8E]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Withdraw report</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Tab 2: Claims */}
          {activeTab === 'claims' && (
            <div role="tabpanel" className="space-y-4">
              {claims.length === 0 ? (
                <div className="rounded-2xl border border-slate-200/80 bg-white/80 p-10 text-center backdrop-blur-md dark:border-white/10 dark:bg-[#131934]/80">
                  <p className="text-base font-semibold text-slate-900 dark:text-white">
                    No verified claims yet
                  </p>
                  <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
                    Items you have successfully verified will appear here while they move through
                    handover.
                  </p>
                </div>
              ) : (
                claims.map((claim) => (
                  <div
                    key={claim.id}
                    className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white/85 p-5 shadow-sm backdrop-blur-md dark:border-white/10 dark:bg-[#131934]/85"
                  >
                    <div>
                      <Link
                        to={`/item/${claim.itemId}`}
                        className="text-base font-semibold text-slate-900 hover:text-[#4F7CFF] dark:text-white dark:hover:text-[#5EEAD4]"
                      >
                        {claim.itemTitle}
                      </Link>
                      <p className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                        Last activity: {claim.timestampDisplay}
                      </p>
                    </div>

                    {claim.status === 'Verified' ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2ECC71]/40 bg-[#2ECC71]/15 px-3.5 py-1 text-xs font-semibold text-[#15803D] dark:text-[#2ECC71]">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Verified</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FF6B6B]/40 bg-[#FF6B6B]/12 px-3.5 py-1 text-xs font-semibold text-[#B91C1C] tabular-nums dark:text-[#FF8E8E]">
                        <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Failed attempts: {claim.failedAttempts}</span>
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {/* Tab 3: Notifications */}
          {activeTab === 'notifications' && (
            <div role="tabpanel" className="space-y-4">
              {notifications.length > 0 && unreadCount > 0 && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void handleMarkAllRead()}
                    className="text-xs font-semibold text-[#335CE8] hover:underline dark:text-[#5EEAD4]"
                  >
                    Mark all as read
                  </button>
                </div>
              )}

              {notifications.length === 0 ? (
                <div className="rounded-2xl border border-slate-200/80 bg-white/80 p-10 text-center backdrop-blur-md dark:border-white/10 dark:bg-[#131934]/80">
                  <p className="text-base font-semibold text-slate-900 dark:text-white">
                    You&apos;re all caught up
                  </p>
                  <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
                    No notifications right now.
                  </p>
                </div>
              ) : (
                notifications.map((notif) => (
                  <div
                    key={notif.id}
                    className={`flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-5 backdrop-blur-md transition-colors ${
                      notif.read
                        ? 'border-slate-200/70 bg-white/65 text-slate-600 dark:border-white/10 dark:bg-[#131934]/60 dark:text-slate-300'
                        : 'border-[#4F7CFF]/40 bg-white/90 text-slate-900 shadow-sm dark:border-[#5EEAD4]/40 dark:bg-[#131934]/90 dark:text-white'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{notif.message}</p>
                      <p className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                        {notif.timestampDisplay} · {notif.read ? 'Read' : 'Unread'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleToggleRead(notif.id)}
                      disabled={notif.read}
                      className="rounded-full border border-slate-300/80 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#4F7CFF] dark:border-white/15 dark:text-slate-200"
                    >
                      {notif.read ? 'Read' : 'Mark read'}
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </>
      )}

      {/* Confirmation dialog for withdrawing a report */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xl dark:border-white/15 dark:bg-[#131934]">
            <h2
              id="delete-dialog-title"
              className="text-lg font-bold text-slate-900 dark:text-white"
            >
              Withdraw found report?
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              This closes <span className="font-semibold">{deleteTarget.title}</span> and removes its
              private photos. This action cannot be undone.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="min-h-[40px] rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 dark:border-white/20 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === deleteTarget.id}
                onClick={() => void handleConfirmDelete()}
                className="min-h-[40px] rounded-full bg-[#FF6B6B] px-5 py-2 text-sm font-semibold text-white hover:bg-[#ef5353] disabled:opacity-60"
              >
                {busyId === deleteTarget.id ? 'Withdrawing...' : 'Withdraw report'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
