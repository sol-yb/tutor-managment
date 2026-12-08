import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, BookOpen, CheckCircle2, GraduationCap, Menu, Search, ShieldCheck, Star, Users, X } from 'lucide-react';
import { ApiError, api } from './services/api';
import { useAuth } from './context/AuthContext';
import { Dashboard } from './pages/Dashboard';
import { DashboardActions } from './pages/DashboardActions';

function PublicLayout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const links = [
    ['Home', '/'], ['About', '/about'], ['How It Works', '/how-it-works'],
    ['Find Tutors', '/tutors'], ['Courses', '/courses'], ['Become a Tutor', '/become-a-tutor'], ['Contact', '/contact'],
  ];
  return (
    <div className="min-h-screen bg-[#f4f7f5] text-slate-800">
      <header className="sticky top-0 z-40 border-b border-forest-900/5 bg-white/95 backdrop-blur">
        <nav className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4 lg:px-8">
          <Link to="/" className="flex items-center gap-2">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-forest-900 text-white"><GraduationCap size={22} /></span>
            <span><b className="block leading-none text-forest-950">MELIHIK</b><small className="font-semibold tracking-[0.18em] text-forest-600">TUTOR</small></span>
          </Link>
          <div className="hidden items-center gap-6 lg:flex">
            {links.map(([label, to]) => <Link key={to} to={to} className="text-sm font-medium text-slate-600 hover:text-forest-700">{label}</Link>)}
          </div>
          <div className="hidden items-center gap-2 lg:flex">
            {user ? (
              <>
                <Link to="/dashboard" className="rounded-lg border border-forest-200 px-4 py-2 text-sm font-bold text-forest-800">Dashboard</Link>
                <button onClick={logout} className="rounded-lg bg-forest-900 px-4 py-2 text-sm font-bold text-white">Sign out</button>
              </>
            ) : (
              <>
                <Link to="/login" className="px-4 py-2 text-sm font-bold text-forest-900">Login</Link>
                <Link to="/register" className="rounded-lg bg-forest-900 px-4 py-2 text-sm font-bold text-white shadow-lg shadow-forest-900/10">Register</Link>
              </>
            )}
          </div>
          <button className="grid h-10 w-10 place-items-center rounded-lg border lg:hidden" onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button>
        </nav>
        {open && (
          <div className="border-t bg-white px-5 py-4 lg:hidden">
            {links.map(([label, to]) => <Link key={to} to={to} className="block py-2 font-medium" onClick={() => setOpen(false)}>{label}</Link>)}
            <Link to="/login" className="mt-3 block rounded-lg bg-forest-900 px-4 py-3 text-center font-bold text-white">Login</Link>
          </div>
        )}
      </header>
      {children}
      <footer className="bg-forest-950 text-white">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 md:grid-cols-4 lg:px-8">
          <div><div className="flex items-center gap-2"><GraduationCap /><b>MELIHIK TUTOR</b></div><p className="mt-4 max-w-xs text-sm leading-6 text-emerald-100/70">Verified tutors. Personalized lessons. Better academic outcomes.</p></div>
          <div><h3 className="font-bold">Platform</h3><div className="mt-4 space-y-2 text-sm text-emerald-100/70"><Link to="/tutors" className="block">Find Tutors</Link><Link to="/courses" className="block">Courses</Link><Link to="/become-a-tutor" className="block">Become a Tutor</Link></div></div>
          <div><h3 className="font-bold">Company</h3><div className="mt-4 space-y-2 text-sm text-emerald-100/70"><Link to="/about" className="block">About Us</Link><Link to="/how-it-works" className="block">How It Works</Link><Link to="/contact" className="block">Contact</Link></div></div>
          <div><h3 className="font-bold">Contact</h3><p className="mt-4 text-sm text-emerald-100/70">support@melihiktutor.com<br />Addis Ababa, Ethiopia</p></div>
        </div>
        <div className="border-t border-white/10 px-5 py-5 text-center text-xs text-emerald-100/50">© {new Date().getFullYear()} Melihik Tutor. All rights reserved.</div>
      </footer>
    </div>
  );
}

function HomePage() {
  const subjects = useQuery({ queryKey: ['subjects'], queryFn: () => api<Array<{ id: string; name: string }>>('/subjects') });
  const tutors = useQuery({ queryKey: ['public-tutors'], queryFn: () => api<{ items: Array<{ id: string; user: { fullName: string }; city?: string; hourlyRate?: string; biography?: string }> }>('/tutors?pageSize=3') });
  const stats = useQuery({
    queryKey: ['public-stats'],
    queryFn: () => api<{ approvedTutors: number; families: number; students: number; completedLessons: number }>('/public/stats'),
    refetchInterval: 30000,
  });
  return (
    <PublicLayout>
      <section className="overflow-hidden bg-forest-950 text-white">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-20 lg:grid-cols-[1.15fr_.85fr] lg:px-8 lg:py-28">
          <div>
            <span className="rounded-full border border-white/15 bg-white/5 px-4 py-2 text-sm text-emerald-100">Personalized learning, at home</span>
            <h1 className="mt-7 max-w-3xl text-5xl font-bold leading-[1.08] tracking-tight md:text-6xl">Personalized Learning. <span className="text-gold">Qualified Tutors.</span> Better Results.</h1>
            <p className="mt-6 max-w-xl text-lg leading-8 text-emerald-100/75">Connect with verified, experienced tutors who understand each student’s goals and teach at the right pace.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/tutors" className="flex items-center gap-2 rounded-lg bg-gold px-5 py-3 font-bold text-forest-950"><Search size={18} /> Find a Tutor</Link>
              <Link to="/become-a-tutor" className="rounded-lg border border-white/20 px-5 py-3 font-bold text-white">Become a Tutor</Link>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            {[
              [stats.data?.data.approvedTutors, 'Verified Tutors'],
              [stats.data?.data.families, 'Families'],
              [subjects.data?.data.length, 'Subjects'],
              [stats.data?.data.completedLessons, 'Completed Lessons'],
            ].map(([value, label]) => (
              <div key={label} className="rounded-2xl border border-white/10 bg-white/[0.07] p-6"><b className="text-3xl text-gold">{value ?? '—'}</b><p className="mt-2 text-sm text-emerald-100/70">{label}</p></div>
            ))}
          </div>
        </div>
      </section>
      <section className="mx-auto max-w-7xl px-5 py-16 lg:px-8">
        <div className="text-center"><p className="font-bold text-forest-600">POPULAR SUBJECTS</p><h2 className="mt-2 text-3xl font-bold text-forest-950">Support for every learning goal</h2></div>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
          {subjects.data?.data.map((subject) => <div key={subject.id} className="rounded-2xl border border-forest-900/5 bg-white p-5 text-center shadow-card"><BookOpen className="mx-auto text-forest-600" /><b className="mt-3 block">{subject.name}</b></div>)}
        </div>
      </section>
      <section className="bg-white">
        <div className="mx-auto max-w-7xl px-5 py-16 lg:px-8">
          <div className="flex items-end justify-between"><div><p className="font-bold text-forest-600">VERIFIED EXPERTS</p><h2 className="mt-2 text-3xl font-bold text-forest-950">Meet featured tutors</h2></div><Link to="/tutors" className="hidden font-bold text-forest-700 sm:block">View all tutors →</Link></div>
          <div className="mt-8 grid gap-5 md:grid-cols-3">
            {tutors.data?.data.items.map((tutor) => (
              <article key={tutor.id} className="rounded-2xl border border-forest-900/5 p-6 shadow-card">
                <div className="flex items-center gap-4"><span className="grid h-14 w-14 place-items-center rounded-full bg-forest-100 text-xl font-bold text-forest-800">{tutor.user.fullName.charAt(0)}</span><div><h3 className="font-bold">{tutor.user.fullName}</h3><p className="text-sm text-slate-500">{tutor.city ?? 'Location available'}</p></div></div>
                <div className="mt-5 flex items-center gap-1 text-amber-500"><Star size={16} fill="currentColor" /><b>Verified</b></div>
              </article>
            ))}
          </div>
        </div>
      </section>
      <section className="mx-auto max-w-7xl px-5 py-16 lg:px-8">
        <div className="grid gap-5 md:grid-cols-3">
          {[['Personalized lessons', 'Plans shaped around the learner.', Users], ['Qualified educators', 'Identity and qualifications reviewed.', ShieldCheck], ['Progress you can see', 'Attendance and academic reports.', CheckCircle2]].map(([title, text, Icon]) => (
            <div key={title as string} className="rounded-2xl bg-forest-50 p-7">{(() => { const I = Icon as typeof Users; return <I className="text-forest-700" /> })()}<h3 className="mt-4 font-bold text-forest-950">{title as string}</h3><p className="mt-2 text-sm text-slate-600">{text as string}</p></div>
          ))}
        </div>
      </section>
    </PublicLayout>
  );
}

function PageHero({ eyebrow, title, text }: { eyebrow: string; title: string; text: string }) {
  return (
    <section className="bg-forest-950 text-white">
      <div className="mx-auto max-w-7xl px-5 py-16 lg:px-8">
        <p className="font-bold text-gold">{eyebrow}</p>
        <h1 className="mt-3 max-w-3xl text-4xl font-bold md:text-5xl">{title}</h1>
        <p className="mt-5 max-w-2xl text-lg text-emerald-100/70">{text}</p>
      </div>
    </section>
  );
}

function AboutPage() {
  return (
    <PublicLayout>
      <PageHero eyebrow="ABOUT MELIHIK TUTOR" title="Learning support built around every student." text="We bring families, qualified tutors, and academic progress into one trusted platform." />
      <section className="mx-auto grid max-w-7xl gap-8 px-5 py-16 md:grid-cols-3 lg:px-8">
        {[
          ['Our mission', 'Make high-quality personalized education accessible.'],
          ['Our standard', 'Verify tutors and protect every learner interaction.'],
          ['Our impact', 'Help families track progress with clear reports.'],
        ].map(([title, text]) => (
          <div key={title} className="rounded-2xl border border-forest-900/5 bg-white p-7 shadow-card">
            <h2 className="font-bold text-forest-950">{title}</h2><p className="mt-3 text-slate-600">{text}</p>
          </div>
        ))}
      </section>
    </PublicLayout>
  );
}

function HowItWorksPage() {
  return (
    <PublicLayout>
      <PageHero eyebrow="HOW IT WORKS" title="Three steps to confident learning." text="From registration to lesson completion, Melihik Tutor keeps the process clear." />
      <section className="mx-auto grid max-w-7xl gap-5 px-5 py-16 md:grid-cols-3 lg:px-8">
        {[
          ['1', 'Tell us your needs', 'Add the student, subject, and learning goals.'],
          ['2', 'Choose a verified tutor', 'An approved tutor is matched and assigned.'],
          ['3', 'Learn and track progress', 'Attend lessons and review academic reports.'],
        ].map(([number, title, text]) => (
          <div key={number} className="rounded-2xl bg-white p-7 shadow-card">
            <span className="grid h-12 w-12 place-items-center rounded-full bg-forest-900 font-bold text-white">{number}</span>
            <h2 className="mt-5 font-bold text-forest-950">{title}</h2><p className="mt-2 text-slate-600">{text}</p>
          </div>
        ))}
      </section>
    </PublicLayout>
  );
}

function CoursesPage() {
  const subjects = useQuery({ queryKey: ['courses'], queryFn: () => api<Array<{ id: string; name: string }>>('/subjects') });
  return (
    <PublicLayout>
      <PageHero eyebrow="COURSES" title="Find the subject support you need." text="Explore available subjects and connect with tutors who match the grade level and learning goal." />
      <section className="mx-auto max-w-7xl px-5 py-16 lg:px-8">
        <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
          {subjects.data?.data.map((subject) => (
            <div key={subject.id} className="rounded-2xl border border-forest-900/5 bg-white p-6 shadow-card">
              <BookOpen className="text-forest-700" /><h2 className="mt-4 font-bold text-forest-950">{subject.name}</h2><p className="mt-2 text-sm text-slate-500">Home tutoring available</p>
            </div>
          ))}
        </div>
      </section>
    </PublicLayout>
  );
}

function BecomeTutorPage() {
  return (
    <PublicLayout>
      <PageHero eyebrow="BECOME A TUTOR" title="Teach with purpose." text="Create a tutor account, submit qualifications and documents, and begin a verified application." />
      <section className="mx-auto max-w-3xl px-5 py-16 lg:px-8">
        <div className="rounded-2xl bg-white p-8 shadow-card">
          <h2 className="text-2xl font-bold text-forest-950">Start your application</h2>
          <p className="mt-3 text-slate-600">Registration creates your secure account. Then complete your profile and submit documents for administrator review.</p>
          <Link to="/register" className="mt-6 inline-flex items-center gap-2 rounded-lg bg-forest-900 px-5 py-3 font-bold text-white">Register as a Tutor <ArrowRight size={18} /></Link>
        </div>
      </section>
    </PublicLayout>
  );
}

function TutorsPage() {
  const [search, setSearch] = useState('');
  const { user } = useAuth();
  const tutors = useQuery({
    queryKey: ['tutors', search],
    queryFn: () => api<{ items: Array<{ id: string; user: { fullName: string }; city?: string; hourlyRate?: string; biography?: string; subjects: Array<{ subject: { name: string } }> }> }>(`/tutors${search ? `?search=${encodeURIComponent(search)}` : ''}`),
  });
  return (
    <PublicLayout>
      <PageHero eyebrow="FIND A TUTOR" title="A qualified tutor for every goal." text="Search approved tutors and view their public profile before submitting a tutoring request." />
      <section className="mx-auto max-w-7xl px-5 py-16 lg:px-8">
        <div className="flex max-w-xl items-center gap-2 rounded-xl border bg-white p-2 shadow-card">
          <Search className="ml-2 text-slate-400" size={20} /><input className="w-full px-2 py-2 outline-none" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search tutor or subject" />
        </div>
        {tutors.isLoading && <p className="mt-8">Loading tutors...</p>}
        <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {tutors.data?.data.items.map((tutor) => (
            <article key={tutor.id} className="rounded-2xl border border-forest-900/5 bg-white p-6 shadow-card">
              <div className="flex items-center gap-4">
                <span className="grid h-14 w-14 place-items-center rounded-full bg-forest-100 text-xl font-bold text-forest-800">{tutor.user.fullName.charAt(0)}</span>
                <div><h2 className="font-bold text-forest-950">{tutor.user.fullName}</h2><p className="text-sm text-slate-500">{tutor.city ?? 'Location not set'}</p></div>
              </div>
              <p className="mt-5 min-h-16 text-sm leading-6 text-slate-600">{tutor.biography ?? 'Verified home tutor ready to support your learning goals.'}</p>
              <p className="mt-2 text-sm text-slate-500">{tutor.subjects.map(({ subject }) => subject.name).join(', ') || 'Subjects not listed'}</p>
              <Link to={user?.role === 'FAMILY' ? `/dashboard/requests?preferredTutorId=${encodeURIComponent(tutor.id)}` : '/register'} className="mt-5 flex items-center justify-between border-t pt-4 font-bold text-forest-700">Request this tutor <ArrowRight size={17} /></Link>
            </article>
          ))}
        </div>
      </section>
    </PublicLayout>
  );
}

function ContactPage() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { user } = useAuth();
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    const form = new FormData(event.currentTarget);
    try {
      await api('/support/tickets', {
        method: 'POST',
        body: JSON.stringify({
          category: 'OTHER',
          subject: String(form.get('subject')),
          description: String(form.get('description')),
        }),
      });
      setSent(true);
      (event.target as HTMLFormElement).reset();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not submit your message');
    } finally {
      setLoading(false);
    }
  };
  return (
    <PublicLayout>
      <PageHero eyebrow="CONTACT" title="We are ready to help." text="Send a message to the Melihik Tutor support team." />
      <section className="mx-auto max-w-3xl px-5 py-16 lg:px-8">
        {user ? (
          <form className="rounded-2xl bg-white p-7 shadow-card" onSubmit={submit}>
            <label className="block text-sm font-bold">Subject<input name="subject" className="mt-2 w-full rounded-lg border p-3" required minLength={2} /></label>
            <label className="mt-4 block text-sm font-bold">How can we help?<textarea name="description" className="mt-2 min-h-36 w-full rounded-lg border p-3" required minLength={10} /></label>
            <button disabled={loading} className="mt-4 rounded-lg bg-forest-900 px-5 py-3 font-bold text-white disabled:opacity-60">{loading ? 'Sending...' : 'Send message'}</button>
            {sent && <p className="mt-4 font-medium text-forest-700">Your support ticket was saved. You can follow it from your dashboard.</p>}
            {error && <p role="alert" className="mt-4 text-red-600">{error}</p>}
          </form>
        ) : (
          <div className="rounded-2xl bg-white p-7 shadow-card">
            <p>Sign in to send a message to the support team and track the response.</p>
            <Link to="/login" className="mt-4 inline-block rounded-lg bg-forest-900 px-5 py-3 font-bold text-white">Sign in to contact support</Link>
          </div>
        )}
      </section>
    </PublicLayout>
  );
}

function AuthPage({ register = false }: { register?: boolean }) {
  const navigate = useNavigate();
  const { login } = useAuth();
  const [form, setForm] = useState({ fullName: '', email: '', phone: '', password: '', role: 'FAMILY' as 'FAMILY' | 'TUTOR' });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [canResendVerification, setCanResendVerification] = useState(false);
  const [resendingVerification, setResendingVerification] = useState(false);
  const [loading, setLoading] = useState(false);
  const resendVerification = async () => {
    setResendingVerification(true);
    setError('');
    try {
      const response = await api('/auth/verify-email/resend-public', {
        method: 'POST',
        body: JSON.stringify({ email: form.email.trim(), password: form.password }),
      });
      setNotice(response.message);
      setFieldErrors((current) => ({ ...current, email: '' }));
      setCanResendVerification(false);
    } catch (caught) {
      if (caught instanceof ApiError && Object.keys(caught.fieldErrors).length > 0) {
        setFieldErrors(caught.fieldErrors);
      } else if (caught instanceof Error && caught.message === 'Invalid email or password') {
        setFieldErrors({ password: caught.message });
      } else {
        setError(caught instanceof Error ? caught.message : 'Could not resend verification email');
      }
    } finally {
      setResendingVerification(false);
    }
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextFieldErrors: Record<string, string> = {};
    if (register && form.fullName.trim().length < 2) nextFieldErrors.fullName = 'Enter your full name (at least 2 characters).';
    const emailInput = event.currentTarget.querySelector<HTMLInputElement>('[name="email"]');
    if (!emailInput?.validity.valid) nextFieldErrors.email = 'Enter a valid email address.';
    if (register) {
      if (form.password.length < 12) nextFieldErrors.password = 'Password must be at least 12 characters.';
      else if (!/[A-Z]/.test(form.password)) nextFieldErrors.password = 'Password must contain an uppercase letter.';
      else if (!/[a-z]/.test(form.password)) nextFieldErrors.password = 'Password must contain a lowercase letter.';
      else if (!/[0-9]/.test(form.password)) nextFieldErrors.password = 'Password must contain a number.';
    } else if (form.password.length < 8) {
      nextFieldErrors.password = 'Password must be at least 8 characters.';
    }
    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      setError('');
      setNotice('');
      return;
    }
    setLoading(true);
    setFieldErrors({});
    setError('');
    setNotice('');
    setCanResendVerification(false);
    try {
      if (register) {
        const response = await api<null>('/auth/register', {
          method: 'POST',
          body: JSON.stringify({ ...form, fullName: form.fullName.trim(), email: form.email.trim() }),
        });
        setNotice(response.message);
        setForm({ fullName: '', email: '', phone: '', password: '', role: 'FAMILY' });
        return;
      }
      const response = await api<{ accessToken: string; user: Parameters<typeof login>[1] }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: form.email.trim(), password: form.password }),
      });
      login(response.data.accessToken, response.data.user);
      navigate('/dashboard');
    } catch (caught) {
      if (caught instanceof ApiError && Object.keys(caught.fieldErrors).length > 0) {
        setFieldErrors(caught.fieldErrors);
      } else if (register && caught instanceof Error && caught.message.includes('email address is already registered')) {
        setFieldErrors({ email: caught.message });
        setCanResendVerification(true);
      } else if (!register && caught instanceof Error && caught.message === 'Invalid email or password') {
        setFieldErrors({ password: caught.message });
      } else if (register && caught instanceof Error && caught.message.startsWith('Your account was created')) {
        setCanResendVerification(true);
        setError(caught.message);
      } else if (!register && caught instanceof Error && caught.message === 'Your tutor application must be approved before you can sign in') {
        try {
          const response = await api<{ accessToken: string; user: Parameters<typeof login>[1] }>('/auth/tutor-application/access', {
            method: 'POST',
            body: JSON.stringify({ email: form.email.trim(), password: form.password }),
          });
          login(response.data.accessToken, response.data.user);
          navigate('/dashboard');
        } catch (applicationError) {
          setError(applicationError instanceof Error ? applicationError.message : caught.message);
        }
      } else {
        setError(caught instanceof Error ? caught.message : 'Request failed');
      }
    } finally {
      setLoading(false);
    }
  };
  return (
    <PublicLayout>
      <main className="mx-auto flex min-h-[650px] max-w-7xl items-center px-5 py-12 lg:px-8">
        <section className="hidden w-1/2 pr-16 lg:block">
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-forest-100 text-forest-800"><ShieldCheck /></span>
          <h1 className="mt-6 text-4xl font-bold text-forest-950">{register ? 'Start your Melihik journey.' : 'Welcome back.'}</h1>
          <p className="mt-4 max-w-lg leading-7 text-slate-600">{register ? 'Create a family account or apply to become a tutor.' : 'Sign in to manage lessons, students, requests, payments, and progress.'}</p>
        </section>
        <form noValidate onSubmit={submit} className="mx-auto w-full max-w-md rounded-2xl border border-forest-900/5 bg-white p-7 shadow-card lg:ml-auto">
          <h2 className="text-2xl font-bold text-forest-950">{register ? 'Create account' : 'Sign in'}</h2>
          {notice && <p role="status" className="mt-4 rounded-lg bg-forest-50 p-3 text-sm text-forest-800">{notice}</p>}
          {register && (
            <>
              <label className="mt-5 block text-sm font-bold text-slate-700">Full name<input name="fullName" autoComplete="name" maxLength={120} className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-3 outline-none focus:border-forest-600" required value={form.fullName} aria-invalid={Boolean(fieldErrors.fullName)} onChange={(event) => { setForm({ ...form, fullName: event.target.value }); setFieldErrors((current) => ({ ...current, fullName: '' })); }} />{fieldErrors.fullName ? <span role="alert" className="mt-1 block text-xs font-medium text-red-700">{fieldErrors.fullName}</span> : <span className="mt-1 block text-xs font-normal text-slate-500">Required. Enter 2 to 120 characters.</span>}</label>
              <label className="mt-3 block text-sm font-bold text-slate-700">Phone number<input name="phone" type="tel" autoComplete="tel" className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-3 outline-none focus:border-forest-600" value={form.phone} aria-invalid={Boolean(fieldErrors.phone)} onChange={(event) => { setForm({ ...form, phone: event.target.value }); setFieldErrors((current) => ({ ...current, phone: '' })); }} />{fieldErrors.phone && <span role="alert" className="mt-1 block text-xs font-medium text-red-700">{fieldErrors.phone}</span>}<span className="mt-1 block text-xs font-normal text-slate-500">Optional</span></label>
              <label className="mt-3 block text-sm font-bold text-slate-700">Account type<select name="role" className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-3" value={form.role} aria-invalid={Boolean(fieldErrors.role)} onChange={(event) => { setForm({ ...form, role: event.target.value as 'FAMILY' | 'TUTOR' }); setFieldErrors((current) => ({ ...current, role: '' })); }}><option value="FAMILY">Family</option><option value="TUTOR">Tutor</option></select>{fieldErrors.role ? <span role="alert" className="mt-1 block text-xs font-medium text-red-700">{fieldErrors.role}</span> : <span className="mt-1 block text-xs font-normal text-slate-500">Required. Choose Family or Tutor.</span>}</label>
            </>
          )}
          <div className="mt-4">
            <label className="block text-sm font-bold text-slate-700">Email<input name="email" type="email" autoComplete="email" className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-3 outline-none focus:border-forest-600" required value={form.email} aria-invalid={Boolean(fieldErrors.email)} onChange={(event) => { setForm({ ...form, email: event.target.value }); setFieldErrors((current) => ({ ...current, email: '' })); }} />{fieldErrors.email ? <span role="alert" className="mt-1 block text-xs font-medium text-red-700">{fieldErrors.email}</span> : register && <span className="mt-1 block text-xs font-normal text-slate-500">Required. Enter a valid email address; we’ll send your verification link here.</span>}</label>
            {register && fieldErrors.email?.includes('already registered') && <button type="button" disabled={resendingVerification} onClick={() => void resendVerification()} className="mt-1 block text-xs font-bold text-forest-700 underline disabled:opacity-60">{resendingVerification ? 'Resending...' : 'Resend verification email'}</button>}
          </div>
          <label className="mt-3 block text-sm font-bold text-slate-700">Password<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-3 outline-none focus:border-forest-600" required minLength={register ? 12 : 8} value={form.password} aria-invalid={Boolean(fieldErrors.password)} onChange={(event) => { setForm({ ...form, password: event.target.value }); setFieldErrors((current) => ({ ...current, password: '' })); }} />{fieldErrors.password ? <span role="alert" className="mt-1 block text-xs font-medium text-red-700">{fieldErrors.password}</span> : register && <span className="mt-1 block text-xs font-normal text-slate-500">At least 12 characters, with an uppercase letter, a lowercase letter, and a number.</span>}</label>
          {error && (
            <div className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
              <p>{error}</p>
              {canResendVerification && <button type="button" disabled={resendingVerification} onClick={() => void resendVerification()} className="mt-2 font-bold underline disabled:opacity-60">{resendingVerification ? 'Resending...' : 'Resend verification email'}</button>}
            </div>
          )}
          <button disabled={loading} className="mt-5 w-full rounded-lg bg-forest-900 py-3 font-bold text-white disabled:opacity-60">{loading ? 'Please wait...' : register ? 'Create account' : 'Sign in'}</button>
          {!register && <p className="mt-3 text-center text-xs text-slate-500">Tutor applicants can access only their application until an administrator approves it.</p>}
          {!register && <Link to="/forgot-password" className="mt-3 block text-center text-sm font-bold text-forest-700">Forgot password?</Link>}
          <p className="mt-5 text-center text-sm text-slate-500">{register ? 'Already have an account?' : 'New to Melihik Tutor?'} <Link to={register ? '/login' : '/register'} className="font-bold text-forest-700">{register ? 'Sign in' : 'Create account'}</Link></p>
        </form>
      </main>
    </PublicLayout>
  );
}

function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { login } = useAuth();
  const [message, setMessage] = useState('Verifying your email...');
  const [error, setError] = useState('');
  const verified = useRef(false);
  const token = searchParams.get('token');

  useEffect(() => {
    if (verified.current) return;
    verified.current = true;
    if (!token) {
      setError('The verification link is missing its token.');
      return;
    }
    api<{ applicationToken: string | null; user: Parameters<typeof login>[1] }>('/auth/verify-email/confirm', {
      method: 'POST',
      body: JSON.stringify({ token }),
    })
      .then((response) => {
        setMessage(response.message);
        if (response.data.applicationToken) {
          login(response.data.applicationToken, response.data.user);
          navigate('/dashboard');
        }
      })
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Email verification failed'));
  }, [token, login, navigate]);

  return (
    <PublicLayout>
      <main className="mx-auto max-w-xl px-5 py-20">
        <section className="rounded-2xl bg-white p-8 text-center shadow-card">
          <h1 className="text-2xl font-bold text-forest-950">Email verification</h1>
          <p className="mt-4 text-slate-600">{error || message}</p>
          <Link to="/login" className="mt-6 inline-block rounded-lg bg-forest-900 px-5 py-3 font-bold text-white">Continue to sign in</Link>
        </section>
      </main>
    </PublicLayout>
  );
}

function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setLoading(true);
    setError('');
    try {
      const response = await api('/auth/password-reset/request', {
        method: 'POST',
        body: JSON.stringify({ email: form.get('email') }),
      });
      setSent(true);
      setError('');
      (event.target as HTMLFormElement).reset();
      if (!response.success) setError(response.message);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Password reset request failed');
    } finally {
      setLoading(false);
    }
  };
  return (
    <PublicLayout>
      <main className="mx-auto max-w-md px-5 py-20">
        <form onSubmit={submit} className="rounded-2xl bg-white p-7 shadow-card">
          <h1 className="text-2xl font-bold text-forest-950">Reset your password</h1>
          <p className="mt-2 text-sm text-slate-600">We’ll email a reset link if the account exists.</p>
          <input name="email" type="email" required className="mt-5 w-full rounded-lg border p-3" placeholder="Email address" />
          <button disabled={loading} className="mt-4 w-full rounded-lg bg-forest-900 p-3 font-bold text-white">{loading ? 'Sending...' : 'Send reset link'}</button>
          {sent && <p className="mt-4 text-forest-700">If the account exists, reset instructions were sent.</p>}
          {error && <p role="alert" className="mt-4 text-red-600">{error}</p>}
        </form>
      </main>
    </PublicLayout>
  );
}

function ResetPasswordPage() {
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget as HTMLFormElement);
    try {
      await api('/auth/password-reset/confirm', { method: 'POST', body: JSON.stringify({ token: new URLSearchParams(location.search).get('token'), password: form.get('password') }) });
      setDone(true);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Password reset failed'); }
  };
  return (
    <PublicLayout>
      <main className="mx-auto max-w-md px-5 py-20">
        <form onSubmit={submit} className="rounded-2xl bg-white p-7 shadow-card">
          <h1 className="text-2xl font-bold text-forest-950">Reset password</h1>
          <input name="password" type="password" required minLength={12} className="mt-5 w-full rounded-lg border p-3" placeholder="New password" />
          <button className="mt-4 w-full rounded-lg bg-forest-900 p-3 font-bold text-white">Update password</button>
          {done && <p className="mt-4 text-forest-700">Password updated successfully.</p>}
          {error && <p className="mt-4 text-red-600">{error}</p>}
        </form>
      </main>
    </PublicLayout>
  );
}

function ProtectedDashboard() {
  const { user, ready } = useAuth();
  if (!ready) return <div className="grid min-h-screen place-items-center text-slate-500">Checking your session...</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== 'SYSTEM_ADMIN' && !user.emailVerifiedAt) return <EmailVerificationRequiredPage />;
  if (user.applicationOnly && user.applicationStatus === 'APPROVED') return <TutorApplicationApprovedPage />;
  if (user.role === 'TUTOR' && user.applicationStatus !== 'APPROVED') return <TutorApprovalPendingPage />;
  return <Dashboard />;
}

function TutorApplicationApprovedPage() {
  const { logout } = useAuth();
  return (
    <PublicLayout>
      <main className="mx-auto max-w-xl px-5 py-20">
        <section className="rounded-2xl bg-white p-8 text-center shadow-card">
          <h1 className="text-2xl font-bold text-forest-950">Your tutor application is approved</h1>
          <p className="mt-4 text-slate-600">Sign in to access your tutor account.</p>
          <button onClick={logout} className="mt-6 rounded-lg bg-forest-900 px-5 py-3 font-bold text-white">Continue to sign in</button>
        </section>
      </main>
    </PublicLayout>
  );
}

function EmailVerificationRequiredPage() {
  const { user, refreshUser, logout } = useAuth();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const resend = async () => {
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const response = await api('/auth/verify-email/resend', { method: 'POST' });
      setMessage(response.message);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not send verification email');
    } finally {
      setLoading(false);
    }
  };
  const checkStatus = async () => {
    setLoading(true);
    setError('');
    try {
      const updatedUser = await refreshUser();
      setMessage(updatedUser.emailVerifiedAt ? 'Email verified. Your dashboard is ready.' : 'Your email is not verified yet. Open the link we sent you.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not check verification status');
    } finally {
      setLoading(false);
    }
  };

  return (
    <PublicLayout>
      <main className="mx-auto max-w-xl px-5 py-20">
        <section className="rounded-2xl bg-white p-8 text-center shadow-card">
          <h1 className="text-2xl font-bold text-forest-950">Verify your email</h1>
          <p className="mt-3 text-slate-600">We sent a verification link to {user?.email}. Verify your address to continue.</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button disabled={loading} onClick={() => void resend()} className="rounded-lg bg-forest-900 px-4 py-3 font-bold text-white">{loading ? 'Please wait...' : 'Resend verification email'}</button>
            <button disabled={loading} onClick={() => void checkStatus()} className="rounded-lg border px-4 py-3 font-bold text-forest-800">I have verified</button>
            <button onClick={logout} className="rounded-lg border px-4 py-3 font-bold">Sign out</button>
          </div>
          {message && <p role="status" className="mt-4 text-forest-700">{message}</p>}
          {error && <p role="alert" className="mt-4 text-red-700">{error}</p>}
        </section>
      </main>
    </PublicLayout>
  );
}

function TutorApprovalPendingPage() {
  const { user, refreshUser, logout } = useAuth();
  const queryClient = useQueryClient();
  const [statusError, setStatusError] = useState('');
  const profile = useQuery({
    queryKey: ['tutor-onboarding-profile', user?.id],
    queryFn: () => api<{ applicationStatus: string }>('/tutor/profile'),
    refetchInterval: 30000,
    enabled: Boolean(user),
  });
  const applicationStatus = profile.data?.data.applicationStatus ?? user?.applicationStatus ?? 'DRAFT';
  const applicationCanBeEdited = ['DRAFT', 'ADDITIONAL_INFORMATION_REQUIRED', 'REJECTED'].includes(applicationStatus);
  const refreshStatus = async () => {
    setStatusError('');
    try {
      await refreshUser();
      await queryClient.invalidateQueries({ queryKey: ['tutor-onboarding-profile', user?.id] });
    } catch (caught) {
      setStatusError(caught instanceof Error ? caught.message : 'Could not refresh application status');
    }
  };
  const onSaved = () => {
    void queryClient.invalidateQueries({ queryKey: ['tutor-onboarding-profile', user?.id] });
    void refreshUser().catch((caught: unknown) => setStatusError(caught instanceof Error ? caught.message : 'Could not refresh account'));
  };

  if (!user) return <Navigate to="/login" replace />;

  return (
    <PublicLayout>
      <main className="mx-auto max-w-4xl px-5 py-12">
        <section className="rounded-2xl bg-white p-7 shadow-card">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-sm font-bold uppercase tracking-wide text-forest-600">Tutor application</p>
              <h1 className="mt-2 text-3xl font-bold text-forest-950">
                {applicationStatus === 'DRAFT' ? 'Complete your tutor application' : 'Your application is being reviewed'}
              </h1>
              <p className="mt-3 text-slate-600">Your tutor dashboard becomes available after an administrator approves your verified application.</p>
              <p className="mt-3 text-sm font-bold text-forest-800">Status: {applicationStatus.replaceAll('_', ' ')}</p>
            </div>
            <button onClick={() => void refreshStatus()} className="rounded-lg border px-4 py-2 font-bold text-forest-800">Refresh status</button>
            <button onClick={logout} className="rounded-lg border px-4 py-2 font-bold">Sign out</button>
          </div>
          {profile.isError && <p role="alert" className="mt-4 text-red-700">{profile.error.message}</p>}
          {statusError && <p role="alert" className="mt-4 text-red-700">{statusError}</p>}
          {profile.data && user.applicationOnly && !applicationCanBeEdited
            ? <p className="mt-6 rounded-lg bg-forest-50 p-4 text-forest-800">Your completed application is with the administrator. You can sign in after it is approved.</p>
            : profile.data && <div className="mt-6"><DashboardActions user={user} module="onboarding" value={profile.data.data} onSaved={onSaved} /></div>}
        </section>
      </main>
    </PublicLayout>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/about" element={<AboutPage />} />
      <Route path="/how-it-works" element={<HowItWorksPage />} />
      <Route path="/tutors" element={<TutorsPage />} />
      <Route path="/courses" element={<CoursesPage />} />
      <Route path="/become-a-tutor" element={<BecomeTutorPage />} />
      <Route path="/contact" element={<ContactPage />} />
      <Route path="/login" element={<AuthPage />} />
      <Route path="/register" element={<AuthPage register />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/family/payments" element={<Navigate to="/dashboard/payments" replace />} />
      <Route path="/dashboard" element={<ProtectedDashboard />} />
      <Route path="/dashboard/:module" element={<ProtectedDashboard />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
