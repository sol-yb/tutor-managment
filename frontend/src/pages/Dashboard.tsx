import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight, Bell, CalendarDays, ChevronRight, ClipboardList, Download, GraduationCap,
  Headphones, LayoutDashboard, LogOut, Plus, Search, Settings, UserRound,
  Users, WalletCards, BookOpen, Star, Send, type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api, downloadFile } from '../services/api';
import { PageHeader } from '../components/PageHeader';
import { DataPanel } from '../components/DataPanel';
import { StatusBadge } from '../components/StatusBadge';
import { DashboardActions } from './DashboardActions';

type Module = { label: string; slug: string; endpoint: string; icon: typeof LayoutDashboard };

const familyModules: Module[] = [
  { label: 'Overview', slug: 'overview', endpoint: '/family/dashboard', icon: LayoutDashboard },
  { label: 'My Students', slug: 'students', endpoint: '/family/students', icon: Users },
  { label: 'Tutoring Requests', slug: 'requests', endpoint: '/requests', icon: ClipboardList },
  { label: 'Lessons', slug: 'lessons', endpoint: '/family/lessons', icon: CalendarDays },
  { label: 'Progress Reports', slug: 'progress', endpoint: '/family/progress', icon: GraduationCap },
  { label: 'Payments', slug: 'payments', endpoint: '/family/payments', icon: WalletCards },
  { label: 'Homework', slug: 'homework', endpoint: '/family/homework', icon: BookOpen },
  { label: 'Reviews', slug: 'reviews', endpoint: '/family/reviews', icon: Star },
  { label: 'Notifications', slug: 'notifications', endpoint: '/notifications', icon: Bell },
  { label: 'Support', slug: 'support', endpoint: '/support/tickets', icon: Headphones },
  { label: 'Messages', slug: 'messages', endpoint: '/conversations', icon: Send },
  { label: 'Terms & Policies', slug: 'terms', endpoint: '/terms/current', icon: ClipboardList },
];

const tutorModules: Module[] = [
  { label: 'Overview', slug: 'overview', endpoint: '/tutor/dashboard', icon: LayoutDashboard },
  { label: 'My Profile', slug: 'profile', endpoint: '/tutor/profile', icon: UserRound },
  { label: 'My Students', slug: 'students', endpoint: '/tutor/students', icon: Users },
  { label: 'Progress Reports', slug: 'progress', endpoint: '/tutor/progress', icon: GraduationCap },
  { label: 'Availability', slug: 'availability', endpoint: '/tutor/availability', icon: CalendarDays },
  { label: 'Assignments', slug: 'assignments', endpoint: '/requests', icon: ClipboardList },
  { label: 'Lessons', slug: 'lessons', endpoint: '/tutor/lessons', icon: CalendarDays },
  { label: 'Homework', slug: 'homework', endpoint: '/tutor/homework', icon: BookOpen },
  { label: 'Earnings', slug: 'earnings', endpoint: '/tutor/earnings', icon: WalletCards },
  { label: 'Notifications', slug: 'notifications', endpoint: '/notifications', icon: Bell },
  { label: 'Support', slug: 'support', endpoint: '/support/tickets', icon: Headphones },
  { label: 'Messages', slug: 'messages', endpoint: '/conversations', icon: Send },
  { label: 'Terms & Policies', slug: 'terms', endpoint: '/terms/current', icon: ClipboardList },
];

const adminModules: Module[] = [
  { label: 'Overview', slug: 'overview', endpoint: '/admin/dashboard', icon: LayoutDashboard },
  { label: 'Tutor Applications', slug: 'applications', endpoint: '/admin/tutor-applications', icon: UserRound },
  { label: 'Families & Students', slug: 'families', endpoint: '/admin/families', icon: Users },
  { label: 'Tutoring Requests', slug: 'requests', endpoint: '/requests', icon: ClipboardList },
  { label: 'Subjects', slug: 'subjects', endpoint: '/admin/subjects', icon: BookOpen },
  { label: 'Payments', slug: 'payments', endpoint: '/admin/payments', icon: WalletCards },
  { label: 'Reports & Analytics', slug: 'reports', endpoint: '/admin/reports/summary', icon: GraduationCap },
  { label: 'Tutor Payouts', slug: 'payouts', endpoint: '/admin/tutor-payouts', icon: WalletCards },
  { label: 'Terms & Policies', slug: 'terms', endpoint: '/admin/terms', icon: ClipboardList },
  { label: 'Audit Logs', slug: 'audit-logs', endpoint: '/admin/audit-logs', icon: ClipboardList },
  { label: 'Support Tickets', slug: 'support', endpoint: '/support/tickets', icon: Headphones },
  { label: 'Settings', slug: 'settings', endpoint: '/admin/settings', icon: Settings },
];

function EmptyState({ text }: { text: string }) {
  return (
    <div className="grid min-h-52 place-items-center text-center text-slate-500">
      <div><ClipboardList className="mx-auto text-forest-300" /><p className="mt-3">{text}</p></div>
    </div>
  );
}

function metricIcon(label: string, fallback: LucideIcon): LucideIcon {
  const key = label.toLowerCase();
  if (/student|family|tutor|user/.test(key)) return Users;
  if (/lesson|session|schedule|availability/.test(key)) return CalendarDays;
  if (/payment|earning|revenue|payout/.test(key)) return WalletCards;
  if (/request|assignment|application/.test(key)) return ClipboardList;
  if (/progress|report|grade/.test(key)) return GraduationCap;
  if (/review|rating/.test(key)) return Star;
  return fallback;
}

function metricModule(label: string, role: string, modules: Module[]): Module {
  const key = label.toLowerCase();
  let slug = 'overview';

  if (/notification/.test(key)) slug = 'notifications';
  else if (/payment|earning|revenue|payout|collected/.test(key)) slug = role === 'TUTOR' ? 'earnings' : 'payments';
  else if (/lesson|session|schedule|availability/.test(key)) slug = 'lessons';
  else if (/progress|report|grade/.test(key)) slug = 'progress';
  else if (/assignment/.test(key)) slug = role === 'TUTOR' ? 'assignments' : 'requests';
  else if (/request|engagement/.test(key)) slug = 'requests';
  else if (/student|family/.test(key)) slug = role === 'SYSTEM_ADMIN' ? 'families' : 'students';
  else if (/tutor|application/.test(key)) slug = role === 'SYSTEM_ADMIN' ? 'applications' : 'profile';

  return modules.find((module) => module.slug === slug) ?? modules[0];
}

function JsonTable({ value, onDelete }: { value: unknown; onDelete?: (id: string) => void }) {
  if (value == null) return <EmptyState text="No information available yet." />;
  if (Array.isArray(value)) {
    if (value.length === 0) return <EmptyState text="No records found." />;
    const first = value[0] as Record<string, unknown>;
    const keys = Object.keys(first).filter((key) => key !== 'passwordHash').slice(0, 7);
    return (
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-forest-50/70">
            <tr>
              {keys.map((key) => <th key={key} className="px-3 py-3 font-bold capitalize text-forest-950">{key.replace(/([A-Z])/g, ' $1')}</th>)}
              {onDelete && <th className="px-3 py-3 font-bold text-forest-950">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {value.map((row, index) => (
              <tr key={index} className="border-b last:border-0">
                {keys.map((key) => {
                  const item = (row as Record<string, unknown>)[key];
                  const text = typeof item === 'object' ? JSON.stringify(item) : String(item ?? '-');
                  return (
                    <td key={key} className="max-w-56 px-3 py-3 text-slate-600">
                      {typeof item === 'string' ? <StatusBadge value={item} /> : text}
                    </td>
                  );
                })}
                {onDelete && (
                  <td className="px-3 py-3">
                    <button
                      onClick={() => onDelete(String((row as Record<string, unknown>).id))}
                      className="font-semibold text-red-700 hover:underline"
                    >
                      Delete
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  const object = value as Record<string, unknown>;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {Object.entries(object).filter(([key]) => key !== 'passwordHash').slice(0, 12).map(([key, item]) => (
        <div key={key} className="rounded-xl border border-forest-900/5 bg-forest-50/50 p-4">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{key.replace(/([A-Z])/g, ' $1')}</p>
          <p className="mt-2 break-words font-semibold text-forest-950">{typeof item === 'object' ? JSON.stringify(item) : String(item ?? '-')}</p>
        </div>
      ))}
    </div>
  );
}

function StudentForm({ onSaved }: { onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const subjects = useQuery({ queryKey: ['student-subjects'], queryFn: () => api<Array<{ id: string; name: string }>>('/subjects'), enabled: open });
  const levels = useQuery({ queryKey: ['grade-levels'], queryFn: () => api<Array<{ id: string; name: string }>>('/grade-levels'), enabled: open });
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget as HTMLFormElement);
    try {
      await api('/family/students', {
        method: 'POST',
        body: JSON.stringify({
          fullName: form.get('fullName'),
          gradeLevelId: form.get('gradeLevelId') || undefined,
          schoolName: form.get('schoolName'),
          learningGoals: form.get('learningGoals'),
          academicChallenges: form.get('academicChallenges'),
          subjectIds: form.getAll('subjectIds'),
        }),
      });
      setOpen(false);
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save student');
    }
  };
  return (
    <>
      <button onClick={() => setOpen(true)} className="flex items-center gap-2 rounded-lg bg-forest-900 px-4 py-2 font-bold text-white">
        <Plus size={17} /> Add Student
      </button>
      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-forest-950/50 p-4">
          <form onSubmit={submit} className="max-h-[90vh] w-full max-w-xl overflow-auto rounded-2xl bg-white p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold text-forest-950">Register Student</h2>
              <button type="button" onClick={() => setOpen(false)}>Close</button>
            </div>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-bold">Full name<input name="fullName" required className="mt-2 w-full rounded-lg border p-3" /></label>
              <label className="text-sm font-bold">Grade level
                <select name="gradeLevelId" className="mt-2 w-full rounded-lg border p-3">
                  <option value="">Select grade</option>
                  {levels.data?.data.map((level) => <option key={level.id} value={level.id}>{level.name}</option>)}
                </select>
              </label>
              <label className="text-sm font-bold sm:col-span-2">School name<input name="schoolName" className="mt-2 w-full rounded-lg border p-3" /></label>
              <label className="text-sm font-bold sm:col-span-2">Learning goals<textarea name="learningGoals" className="mt-2 min-h-20 w-full rounded-lg border p-3" /></label>
              <label className="text-sm font-bold sm:col-span-2">Academic challenges<textarea name="academicChallenges" className="mt-2 min-h-20 w-full rounded-lg border p-3" /></label>
              <fieldset className="sm:col-span-2">
                <legend className="text-sm font-bold">Subjects</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {subjects.data?.data.map((subject) => (
                    <label key={subject.id} className="rounded-lg border px-3 py-2 text-sm">
                      <input name="subjectIds" type="checkbox" value={subject.id} className="mr-2" />{subject.name}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
            {error && <p className="mt-4 text-sm text-red-600">{error}</p>}
            <button className="mt-5 w-full rounded-lg bg-forest-900 py-3 font-bold text-white">Save Student</button>
          </form>
        </div>
      )}
    </>
  );
}

export function Dashboard() {
  const { user, logout } = useAuth();
  const params = useParams();
  const queryClient = useQueryClient();
  const [exportError, setExportError] = useState('');
  const notifications = useQuery({
    queryKey: ['dashboard-notification-count', user?.id],
    queryFn: () => api<{ items: Array<{ readAt: string | null }> }>('/notifications?pageSize=100'),
    refetchInterval: 30000,
  });
  const unreadCount = notifications.data?.data.items.filter((item) => !item.readAt).length ?? 0;
  const modules = user?.role === 'SYSTEM_ADMIN'
    ? adminModules
    : user?.role === 'TUTOR'
      ? tutorModules
      : familyModules;
  const active = modules.find((module) => module.slug === params.module) ?? modules[0];
  const data = useQuery({
    queryKey: ['dashboard-module', user?.id, active.endpoint],
    queryFn: () => api<unknown>(active.endpoint),
    refetchInterval: 30000,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['dashboard-module', user?.id, active.endpoint] });

  const deleteRecord = async (id: string) => {
    const endpoint = user?.role === 'FAMILY'
      ? `/family/students/${encodeURIComponent(id)}`
      : `/admin/subjects/${encodeURIComponent(id)}`;
    if (!window.confirm('Delete or deactivate this record?')) return;
    try {
      await api(endpoint, { method: 'DELETE' });
      refresh();
    } catch (caught) {
      window.alert(caught instanceof Error ? caught.message : 'Could not delete the record');
    }
  };

  const downloadCsv = async () => {
    setExportError('');
    try {
      await downloadFile('/admin/reports/payments.csv', 'payments.csv');
    } catch (caught) {
      setExportError(caught instanceof Error ? caught.message : 'CSV download failed');
    }
  };
  const downloadPdf = async () => {
    setExportError('');
    try {
      await downloadFile('/admin/reports/payments.pdf', 'payments.pdf');
    } catch (caught) {
      setExportError(caught instanceof Error ? caught.message : 'PDF download failed');
    }
  };

  if (!user) return null;

  let action = null;
  if (user.role === 'FAMILY' && active.slug === 'students') action = <StudentForm onSaved={refresh} />;
  if (user.role === 'SYSTEM_ADMIN' && active.slug === 'payments') {
    action = (
      <button onClick={downloadCsv} className="flex items-center gap-2 rounded-lg border border-forest-700 px-4 py-2 font-bold text-forest-800">
        <Download size={17} /> Export CSV
      </button>
    );
  }
  if (user.role === 'SYSTEM_ADMIN' && active.slug === 'reports') {
    action = (
      <div className="flex gap-2">
        <button onClick={downloadCsv} className="flex items-center gap-2 rounded-lg border border-forest-700 px-4 py-2 font-bold text-forest-800"><Download size={17} /> CSV</button>
        <button onClick={downloadPdf} className="flex items-center gap-2 rounded-lg border border-forest-700 px-4 py-2 font-bold text-forest-800"><Download size={17} /> PDF</button>
      </div>
    );
  }

  return (
    <main className="dashboard-shell min-h-screen bg-[#f6f8f7] text-slate-800">
      <aside className="fixed bottom-0 left-0 top-0 z-30 hidden w-72 overflow-y-auto border-r border-slate-200/80 bg-white p-5 text-slate-800 shadow-[8px_0_32px_rgba(15,23,42,0.03)] md:block">
        <div className="flex items-center gap-3 px-2">
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-gradient-to-br from-forest-700 to-forest-950 text-white shadow-lg shadow-forest-900/15"><GraduationCap size={22} strokeWidth={1.8} /></span>
          <div><b className="tracking-wide text-forest-950">MELIHIK</b><small className="block text-[10px] font-bold tracking-[0.2em] text-forest-600">TUTOR</small></div>
        </div>
        <div className="mt-7 rounded-2xl border border-slate-200/80 bg-slate-50 p-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">{user.role.replaceAll('_', ' ')}</p>
          <p className="mt-1 truncate text-sm font-bold text-slate-800">{user.fullName}</p>
        </div>
        <p className="mb-2 mt-7 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Workspace</p>
        <nav aria-label="Dashboard navigation" className="space-y-1">
          {modules.map((module) => {
            const Icon = module.icon;
            const isActive = active.slug === module.slug;
            return (
              <Link
                key={module.slug}
                to={`/dashboard/${module.slug}`}
                aria-current={isActive ? 'page' : undefined}
                className={isActive
                  ? 'flex items-center justify-between rounded-xl bg-forest-50 px-3 py-2.5 text-sm font-semibold text-forest-900 ring-1 ring-forest-700/10'
                  : 'flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium text-slate-500 hover:bg-slate-50 hover:text-forest-900'}
              >
                <span className="flex items-center gap-3"><Icon size={18} strokeWidth={1.8} />{module.label}</span>
                {isActive && <ChevronRight size={15} strokeWidth={2} />}
              </Link>
            );
          })}
        </nav>
        <button onClick={logout} className="mt-8 flex w-full items-center gap-3 rounded-xl border border-slate-200 px-3 py-3 text-sm font-semibold text-slate-500 hover:bg-slate-50 hover:text-forest-900">
          <LogOut size={18} strokeWidth={1.8} /> Sign out
        </button>
      </aside>
      <section className="md:ml-72">
        <header className="sticky top-0 z-20 flex min-h-[72px] items-center justify-between border-b border-slate-200/80 bg-white/90 px-5 py-3 backdrop-blur-xl md:px-8">
          <div className="relative hidden w-72 items-center sm:flex">
            <Search className="absolute left-3 text-slate-400" size={17} strokeWidth={1.8} />
            <input className="w-full rounded-xl border border-slate-200 bg-slate-50/80 py-2.5 pl-10 pr-3 text-sm outline-none transition focus:border-forest-600 focus:bg-white focus:ring-4 focus:ring-forest-700/10" placeholder="Search platform" />
          </div>
          <div className="ml-auto flex items-center gap-3">
            <Link to="/dashboard/notifications" aria-label={`${unreadCount} unread notifications`} className="relative grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-forest-800">
              <Bell size={18} strokeWidth={1.8} />
              {unreadCount > 0 && <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-forest-700 px-1 text-[10px] font-bold text-white">{unreadCount}</span>}
            </Link>
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-forest-100 text-sm font-bold text-forest-800 ring-1 ring-forest-700/10">{user.fullName.charAt(0)}</span>
          </div>
        </header>
        <nav aria-label="Dashboard navigation" className="flex gap-2 overflow-x-auto border-b border-slate-200/80 bg-white px-4 py-3 md:hidden">
          {modules.map((module) => {
            const Icon = module.icon;
            const isActive = active.slug === module.slug;
            return (
              <Link
                key={module.slug}
                to={`/dashboard/${module.slug}`}
                aria-current={isActive ? 'page' : undefined}
                className={isActive
                  ? 'flex shrink-0 items-center gap-2 rounded-xl bg-forest-50 px-3 py-2 text-xs font-semibold text-forest-900'
                  : 'flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-50'}
              >
                <Icon size={16} strokeWidth={1.8} />{module.label}
              </Link>
            );
          })}
        </nav>
        <div className="p-5 md:p-8">
          <PageHeader title={active.label} subtitle={`${user.role.replaceAll('_', ' ').toLowerCase()} workspace`} action={action} icon={active.icon} />
          {exportError && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{exportError}</p>}
          {(!['payouts', 'terms'].includes(active.slug) || data.isSuccess) && (
            <DashboardActions user={user} module={active.slug} value={data.data?.data} onSaved={refresh} />
          )}
          {active.slug === 'overview' && data.isSuccess && (
            <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {Object.entries(data.data.data as Record<string, unknown>).slice(0, 4).map(([key, value]) => {
                const Icon = metricIcon(key, active.icon);
                const destination = metricModule(key, user.role, modules);
                return (
                  <Link
                    key={key}
                    to={`/dashboard/${destination.slug}`}
                    aria-label={`View ${destination.label} for ${key.replace(/([A-Z])/g, ' $1')}`}
                    className="group block rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_28px_rgba(15,23,42,0.04)] transition hover:-translate-y-0.5 hover:border-forest-700/20 hover:shadow-card"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-xs font-bold uppercase tracking-[0.1em] text-slate-400">{key.replace(/([A-Z])/g, ' $1')}</p>
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-forest-50 text-forest-700 transition group-hover:bg-forest-700 group-hover:text-white"><Icon size={19} strokeWidth={1.8} /></span>
                    </div>
                    <p className="mt-3 text-3xl font-bold tracking-tight text-forest-950">{typeof value === 'object' ? '-' : String(value)}</p>
                    <span className="mt-4 flex items-center gap-1 text-xs font-semibold text-forest-700">
                      View {destination.label}<ArrowUpRight size={14} strokeWidth={2} className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
          {['payouts', 'terms'].includes(active.slug) && data.isLoading && <DataPanel><div className="grid min-h-32 place-items-center text-slate-500">Loading {active.label.toLowerCase()}...</div></DataPanel>}
          {['payouts', 'terms'].includes(active.slug) && data.isError && <DataPanel><div role="alert" className="rounded-lg bg-red-50 p-4 text-red-700">{data.error.message}</div></DataPanel>}
          {!['payouts', 'terms'].includes(active.slug) && (
            <DataPanel>
              {data.isLoading && <div className="grid min-h-52 place-items-center text-slate-500">Loading {active.label.toLowerCase()}...</div>}
              {data.isError && <div className="rounded-lg bg-red-50 p-4 text-red-700">{data.error.message}</div>}
              {data.isSuccess && (
                <JsonTable
                  value={data.data.data && typeof data.data.data === 'object' && 'items' in data.data.data
                    ? (data.data.data as { items: unknown[] }).items
                    : data.data.data}
                  onDelete={(user.role === 'FAMILY' && active.slug === 'students') || (user.role === 'SYSTEM_ADMIN' && active.slug === 'subjects')
                    ? deleteRecord
                    : undefined}
                />
              )}
            </DataPanel>
          )}
        </div>
      </section>
    </main>
  );
}
