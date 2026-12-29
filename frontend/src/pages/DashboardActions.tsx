import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { api, downloadFile } from '../services/api';
import type { AuthUser } from '../context/AuthContext';

type Field = {
  name: string;
  label: string;
  type?: 'text' | 'email' | 'number' | 'textarea' | 'select';
  required?: boolean;
  options?: Array<{ value: string; label: string }>;
};

function ApiForm({
  title,
  endpoint,
  fields,
  onSaved,
  method = 'POST',
  submitLabel = 'Save',
}: {
  title: string;
  endpoint: string;
  fields: Field[];
  onSaved: () => void;
  method?: 'POST' | 'PUT';
  submitLabel?: string;
}) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const payload: Record<string, string | number> = {};
    for (const field of fields) {
      const value = String(form.get(field.name) ?? '');
      if (field.type === 'number' && value) payload[field.name] = Number(value);
      else if (value) payload[field.name] = value;
    }

    setSaving(true);
    setError('');
    try {
      await api(endpoint, { method, body: JSON.stringify(payload) });
      formElement.reset();
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save changes');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="mb-5 rounded-2xl border border-forest-900/5 bg-white p-5 shadow-card">
      <h2 className="font-bold text-forest-950">{title}</h2>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {fields.map((field) => (
          <label key={field.name} className="text-sm font-semibold text-slate-700">
            {field.label}
            {field.type === 'textarea' ? (
              <textarea name={field.name} required={field.required} className="mt-1 min-h-20 w-full rounded-lg border p-3" />
            ) : field.type === 'select' ? (
              <select name={field.name} required={field.required} className="mt-1 w-full rounded-lg border bg-white p-3">
                <option value="">Select...</option>
                {field.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            ) : (
              <input name={field.name} type={field.type ?? 'text'} required={field.required} min={field.type === 'number' ? '0' : undefined} step={field.type === 'number' ? 'any' : undefined} className="mt-1 w-full rounded-lg border p-3" />
            )}
          </label>
        ))}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      <button disabled={saving} className="mt-4 rounded-lg bg-forest-900 px-4 py-2 font-bold text-white disabled:opacity-60">{saving ? 'Saving...' : submitLabel}</button>
    </form>
  );
}

function FamilyRequestForm({ onSaved }: { onSaved: () => void }) {
  const [searchParams] = useSearchParams();
  const students = useQuery({ queryKey: ['family-students'], queryFn: () => api<Array<{ id: string; fullName: string }>>('/family/students') });
  const subjects = useQuery({ queryKey: ['active-subjects'], queryFn: () => api<Array<{ id: string; name: string }>>('/subjects') });
  const tutors = useQuery({
    queryKey: ['approved-tutors-request'],
    queryFn: () => api<{ items: Array<{ id: string; user: { fullName: string } }> }>('/tutors?pageSize=100'),
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const preferredStart = String(form.get('preferredStart') ?? '');
    const payload = {
      studentId: String(form.get('studentId')),
      subjectId: String(form.get('subjectId')),
      preferredTutorId: String(form.get('preferredTutorId') || '') || undefined,
      type: String(form.get('type')),
      goals: String(form.get('goals') || '') || undefined,
      preferredLocation: String(form.get('preferredLocation') || '') || undefined,
      preferredStart: preferredStart ? new Date(preferredStart).toISOString() : undefined,
      preferredDays: form.getAll('preferredDays'),
      preferredTime: String(form.get('preferredTime') || '') || undefined,
      sessionsPerWeek: form.get('sessionsPerWeek') ? Number(form.get('sessionsPerWeek')) : undefined,
      lessonDuration: form.get('lessonDuration') ? Number(form.get('lessonDuration')) : undefined,
      additionalRequirements: String(form.get('additionalRequirements') || '') || undefined,
    };
    setSaving(true);
    setError('');
    try {
      await api('/requests', { method: 'POST', body: JSON.stringify(payload) });
      formElement.reset();
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not submit the request');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="mb-5 rounded-2xl border border-forest-900/5 bg-white p-5 shadow-card">
      <h2 className="font-bold text-forest-950">Create a tutoring request</h2>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <label className="text-sm font-semibold">Student<select name="studentId" required className="mt-1 w-full rounded-lg border bg-white p-3"><option value="">Select student</option>{students.data?.data.map((student) => <option key={student.id} value={student.id}>{student.fullName}</option>)}</select></label>
        <label className="text-sm font-semibold">Subject<select name="subjectId" required className="mt-1 w-full rounded-lg border bg-white p-3"><option value="">Select subject</option>{subjects.data?.data.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label>
        <label className="text-sm font-semibold">Request type<select name="type" required className="mt-1 w-full rounded-lg border bg-white p-3"><option value="REGULAR">Regular</option><option value="INTENSIVE">Intensive</option><option value="EXAM_PREPARATION">Exam preparation</option><option value="HOMEWORK_SUPPORT">Homework support</option></select></label>
        <label className="text-sm font-semibold">Preferred tutor (optional)<select name="preferredTutorId" defaultValue={searchParams.get('preferredTutorId') ?? ''} className="mt-1 w-full rounded-lg border bg-white p-3"><option value="">No preference</option>{tutors.data?.data.items.map((tutor) => <option key={tutor.id} value={tutor.id}>{tutor.user.fullName}</option>)}</select></label>
        <label className="text-sm font-semibold">Preferred start<input name="preferredStart" type="datetime-local" className="mt-1 w-full rounded-lg border p-3" /></label>
        <label className="text-sm font-semibold">Preferred location<input name="preferredLocation" className="mt-1 w-full rounded-lg border p-3" /></label>
        <label className="text-sm font-semibold md:col-span-2">Learning goals<textarea name="goals" className="mt-1 min-h-20 w-full rounded-lg border p-3" /></label>
        <label className="text-sm font-semibold">Sessions per week<input name="sessionsPerWeek" type="number" min="1" max="7" className="mt-1 w-full rounded-lg border p-3" /></label>
        <label className="text-sm font-semibold">Lesson duration (minutes)<input name="lessonDuration" type="number" min="1" max="480" className="mt-1 w-full rounded-lg border p-3" /></label>
        <label className="text-sm font-semibold">Preferred time<input name="preferredTime" type="time" className="mt-1 w-full rounded-lg border p-3" /></label>
        <fieldset className="md:col-span-2">
          <legend className="text-sm font-semibold">Preferred days</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((day) => <label key={day} className="rounded-lg border px-3 py-2 text-sm"><input name="preferredDays" type="checkbox" value={day} className="mr-2" />{day}</label>)}
          </div>
        </fieldset>
        <label className="text-sm font-semibold md:col-span-2">Additional requirements<textarea name="additionalRequirements" className="mt-1 min-h-20 w-full rounded-lg border p-3" /></label>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      <button disabled={saving || students.isLoading || subjects.isLoading} className="mt-4 rounded-lg bg-forest-900 px-4 py-2 font-bold text-white disabled:opacity-60">{saving ? 'Submitting...' : 'Submit request'}</button>
    </form>
  );
}

function ApplicationActions({ value, onSaved }: { value: unknown; onSaved: () => void }) {
  type History = { id: string; status: string; reason: string | null; createdAt: string };
  type Application = {
    id: string;
    status: string;
    tutor: {
      user: { fullName: string; email: string; phone: string | null };
      address: string | null;
      city: string | null;
      preferredLocation: string | null;
      experienceYears: number | null;
      hourlyRate: string | number | null;
      biography: string | null;
      teachingMethodology: string | null;
      teachingLanguages: string[];
      gradeLevels: string[];
      subjects: Array<{ subject: { name: string } }>;
      qualifications: Array<{ id: string; institution: string; degree: string; fieldOfStudy: string | null; graduationYear: number | null; additionalInfo: string | null }>;
      documents?: Array<{ id: string; fileName: string; type: string }>;
    };
  };
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [history, setHistory] = useState<Record<string, History[]>>({});
  const items = (value as { items?: Application[] } | null)?.items ?? [];
  if (!items.length) return null;

  const update = async (form: FormData, id: string) => {
    setError('');
    setNotice('');
    try {
      const response = await api(`/admin/tutor-applications/${encodeURIComponent(id)}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status: form.get('status'), reason: form.get('reason') || undefined }),
      });
      setNotice(response.message);
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not update application');
    }
  };
  const loadHistory = async (id: string) => {
    setError('');
    try {
      const response = await api<History[]>(`/admin/tutor-applications/${encodeURIComponent(id)}/history`);
      setHistory((current) => ({ ...current, [id]: response.data }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load application history');
    }
  };
  const downloadDocument = async (document: { id: string; fileName: string }) => {
    setError('');
    try {
      await downloadFile(`/tutor/documents/${encodeURIComponent(document.id)}/download`, document.fileName);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not download application document');
    }
  };

  return (
    <section className="mb-5 rounded-2xl border border-forest-900/5 bg-white p-5 shadow-card">
      <h2 className="font-bold text-forest-950">Review tutor applications</h2>
      <div className="mt-4 space-y-3">
        {items.map((item) => (
          <div key={item.id} className="rounded-xl border p-3">
            <form onSubmit={(event) => { event.preventDefault(); void update(new FormData(event.currentTarget), item.id); }} className="flex flex-wrap items-end gap-3">
              <div className="mr-auto min-w-48"><b>{item.tutor.user.fullName}</b><p className="text-xs text-slate-500">{item.status}</p></div>
              <select name="status" defaultValue={item.status === 'SUBMITTED' ? 'UNDER_REVIEW' : item.status} className="rounded-lg border p-2"><option value="UNDER_REVIEW">Under review</option><option value="ADDITIONAL_INFORMATION_REQUIRED">Request information</option><option value="APPROVED">Approve</option><option value="REJECTED">Reject</option><option value="SUSPENDED">Suspend</option></select>
              <input name="reason" placeholder="Review note" className="rounded-lg border p-2" />
              <button className="rounded-lg bg-forest-900 px-3 py-2 text-sm font-bold text-white">Update</button>
            </form>
            <div className="mt-3 grid gap-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-700 md:grid-cols-2">
              <p><b>Email:</b> {item.tutor.user.email}</p>
              <p><b>Phone:</b> {item.tutor.user.phone || 'Not provided'}</p>
              <p><b>City:</b> {item.tutor.city || 'Not provided'}</p>
              <p><b>Address:</b> {item.tutor.address || 'Not provided'}</p>
              <p><b>Preferred location:</b> {item.tutor.preferredLocation || 'Not provided'}</p>
              <p><b>Experience:</b> {item.tutor.experienceYears ?? 'Not provided'} years</p>
              <p><b>Hourly rate:</b> {item.tutor.hourlyRate ?? 'Not provided'}</p>
              <p><b>Teaching languages:</b> {item.tutor.teachingLanguages.join(', ') || 'Not provided'}</p>
              <p><b>Subjects:</b> {item.tutor.subjects.map(({ subject }) => subject.name).join(', ') || 'Not provided'}</p>
              <p><b>Grade levels:</b> {item.tutor.gradeLevels.join(', ') || 'Not provided'}</p>
              <p className="md:col-span-2"><b>Biography:</b> {item.tutor.biography || 'Not provided'}</p>
              <p className="md:col-span-2"><b>Teaching methodology:</b> {item.tutor.teachingMethodology || 'Not provided'}</p>
              <div className="md:col-span-2">
                <b>Qualifications:</b>
                {item.tutor.qualifications.length
                  ? <ul className="ml-5 list-disc">{item.tutor.qualifications.map((qualification) => <li key={qualification.id}>{qualification.degree} — {qualification.institution}{qualification.fieldOfStudy ? ` · ${qualification.fieldOfStudy}` : ''}{qualification.graduationYear ? ` · ${qualification.graduationYear}` : ''}{qualification.additionalInfo ? ` · ${qualification.additionalInfo}` : ''}</li>)}</ul>
                  : <span> Not provided</span>}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {item.tutor.documents?.map((document) => <button key={document.id} onClick={() => void downloadDocument(document)} className="rounded-lg border px-3 py-2 text-xs font-bold">{document.type}: {document.fileName}</button>)}
              <button onClick={() => void loadHistory(item.id)} className="rounded-lg border px-3 py-2 text-xs font-bold">View status history</button>
            </div>
            {history[item.id]?.map((entry) => <p key={entry.id} className="mt-2 text-sm text-slate-600">{entry.status} · {new Date(entry.createdAt).toLocaleString()}{entry.reason ? ` · ${entry.reason}` : ''}</p>)}
          </div>
        ))}
      </div>
      {notice && <p role="status" className="mt-3 text-sm text-forest-700">{notice}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </section>
  );
}

function TutorDocumentForm({ onSaved }: { onSaved: () => void }) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError('');
    try {
      await api('/tutor/documents', { method: 'POST', body: form });
      formElement.reset();
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not upload document');
    } finally {
      setSaving(false);
    }
  };
  return (
    <form onSubmit={submit} className="mb-5 rounded-2xl border border-forest-900/5 bg-white p-5 shadow-card">
      <h2 className="font-bold text-forest-950">Upload verification document</h2>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <select name="type" required className="rounded-lg border bg-white p-3"><option value="CERTIFICATE">Certificate</option><option value="TRANSCRIPT">Transcript</option><option value="IDENTITY">Identity</option><option value="CV">CV</option><option value="OTHER">Other</option></select>
        <input name="document" type="file" accept=".pdf,.jpg,.jpeg,.png" required className="max-w-full rounded-lg border p-2" />
        <button disabled={saving} className="rounded-lg bg-forest-900 px-4 py-2 font-bold text-white">{saving ? 'Uploading...' : 'Upload'}</button>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </form>
  );
}

function TutorQualificationsEditor({ value, onSaved }: { value: unknown; onSaved: () => void }) {
  type Qualification = { id: string; institution: string; degree: string; fieldOfStudy: string | null; graduationYear: number | null; additionalInfo: string | null };
  const qualifications = (value as { qualifications?: Qualification[] } | null)?.qualifications ?? [];
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = async (event: FormEvent<HTMLFormElement>, id?: string) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const payload = {
      institution: form.get('institution'),
      degree: form.get('degree'),
      fieldOfStudy: form.get('fieldOfStudy') || undefined,
      graduationYear: form.get('graduationYear') ? Number(form.get('graduationYear')) : null,
      additionalInfo: form.get('additionalInfo') || undefined,
    };
    const errorKey = id ?? 'new';
    setErrors((current) => ({ ...current, [errorKey]: '' }));
    try {
      await api(id ? `/tutor/qualifications/${encodeURIComponent(id)}` : '/tutor/qualifications', {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      if (!id) formElement.reset();
      onSaved();
    } catch (caught) {
      setErrors((current) => ({ ...current, [errorKey]: caught instanceof Error ? caught.message : 'Could not save qualification' }));
    }
  };
  const remove = async (id: string) => {
    setErrors((current) => ({ ...current, [id]: '' }));
    try {
      await api(`/tutor/qualifications/${encodeURIComponent(id)}`, { method: 'DELETE' });
      onSaved();
    } catch (caught) {
      setErrors((current) => ({ ...current, [id]: caught instanceof Error ? caught.message : 'Could not remove qualification' }));
    }
  };
  const fields = (qualification?: Qualification) => <>
    <input name="institution" required minLength={2} defaultValue={qualification?.institution ?? ''} placeholder="Institution" className="rounded-lg border p-3" />
    <input name="degree" required minLength={2} defaultValue={qualification?.degree ?? ''} placeholder="Degree or certificate" className="rounded-lg border p-3" />
    <input name="fieldOfStudy" defaultValue={qualification?.fieldOfStudy ?? ''} placeholder="Field of study" className="rounded-lg border p-3" />
    <input name="graduationYear" type="number" min="1900" max={new Date().getFullYear() + 10} defaultValue={qualification?.graduationYear ?? ''} placeholder="Graduation year" className="rounded-lg border p-3" />
    <input name="additionalInfo" defaultValue={qualification?.additionalInfo ?? ''} placeholder="Additional information" className="rounded-lg border p-3 md:col-span-2" />
  </>;
  return (
    <section className="mb-5 rounded-2xl bg-white p-5 shadow-card">
      <h2 className="font-bold text-forest-950">Education and qualifications</h2>
      <form onSubmit={(event) => void save(event)} className="mt-4 grid gap-3 md:grid-cols-2">
        {fields()}
        {errors.new && <p role="alert" className="text-sm text-red-700 md:col-span-2">{errors.new}</p>}
        <button className="w-fit rounded-lg bg-forest-900 px-4 py-2 font-bold text-white">Add qualification</button>
      </form>
      <div className="mt-5 space-y-4">
        {qualifications.map((qualification) => (
          <div key={qualification.id} className="border-t pt-4">
            <form onSubmit={(event) => void save(event, qualification.id)} className="grid gap-3 md:grid-cols-2">
              {fields(qualification)}
              <div className="flex flex-wrap gap-2 md:col-span-2">
                <button className="rounded-lg border px-3 py-2 text-sm font-bold">Save qualification</button>
                <button type="button" onClick={() => void remove(qualification.id)} className="rounded-lg border border-red-200 px-3 py-2 text-sm font-bold text-red-700">Remove</button>
              </div>
              {errors[qualification.id] && <p role="alert" className="text-sm text-red-700 md:col-span-2">{errors[qualification.id]}</p>}
            </form>
          </div>
        ))}
        {!qualifications.length && <p className="text-sm text-slate-600">No qualifications recorded yet.</p>}
      </div>
    </section>
  );
}

function SettingsEditor({ value, onSaved }: { value: unknown; onSaved: () => void }) {
  const [error, setError] = useState('');
  const items = Array.isArray(value) ? value as Array<{ key: string; value: string }> : [];
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const key = String(form.get('key'));
    try {
      await api(`/admin/settings/${encodeURIComponent(key)}`, {
        method: 'PUT',
        body: JSON.stringify({ value: String(form.get('value')) }),
      });
      formElement.reset();
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not update setting');
    }
  };
  return (
    <section className="mb-5 rounded-2xl border border-forest-900/5 bg-white p-5 shadow-card">
      <h2 className="font-bold text-forest-950">Platform settings</h2>
      {items.length > 0 && <div className="mt-3 space-y-2">{items.map((item) => <p key={item.key} className="text-sm"><b>{item.key}</b>: {item.value}</p>)}</div>}
      <form onSubmit={submit} className="mt-4 flex flex-wrap gap-3">
        <select name="key" required className="rounded-lg border bg-white p-3"><option value="">Choose setting</option>{items.map((item) => <option key={item.key} value={item.key}>{item.key}</option>)}<option value="platform.commissionRate">platform.commissionRate</option></select>
        <input name="value" required className="rounded-lg border p-3" placeholder="New value" />
        <button className="rounded-lg bg-forest-900 px-4 py-2 font-bold text-white">Save setting</button>
      </form>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </section>
  );
}

function CurrentTermsActions({ value, onSaved }: { value: unknown; onSaved: () => void }) {
  type Document = { id: string; type: string; version: string; title: string; content: string; acceptedAt: string | null; requiredForTutorApplication?: boolean };
  const documents = Array.isArray(value) ? value as Document[] : [];
  const [errors, setErrors] = useState<Record<string, string>>({});
  const accept = async (id: string) => {
    setErrors((current) => ({ ...current, [id]: '' }));
    try {
      await api('/terms/accept', { method: 'POST', body: JSON.stringify({ documentId: id }) });
      onSaved();
    } catch (caught) {
      setErrors((current) => ({ ...current, [id]: caught instanceof Error ? caught.message : 'Could not accept terms' }));
    }
  };
  return (
    <section className="mb-5 space-y-4">
      {!documents.length && <div className="rounded-2xl bg-white p-5 text-sm text-slate-600 shadow-card">No current terms have been published by the platform administrator.</div>}
      {documents.map((document) => (
        <article key={document.id} className="rounded-2xl bg-white p-5 shadow-card">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><p className="text-xs font-bold uppercase text-forest-700">{document.type} · Version {document.version}</p><h2 className="mt-1 text-lg font-bold text-forest-950">{document.title}</h2></div>
            {document.acceptedAt
              ? <span className="rounded-full bg-forest-100 px-3 py-1 text-sm font-bold text-forest-800">Accepted {new Date(document.acceptedAt).toLocaleDateString()}</span>
              : <button onClick={() => void accept(document.id)} className="rounded-lg bg-forest-900 px-4 py-2 text-sm font-bold text-white">Accept</button>}
          </div>
          <div className="mt-4 whitespace-pre-wrap rounded-lg bg-slate-50 p-4 text-sm leading-6 text-slate-700">{document.content}</div>
          {errors[document.id] && <p role="alert" className="mt-3 text-sm text-red-700">{errors[document.id]}</p>}
        </article>
      ))}
    </section>
  );
}

function TutorApplicationSubmit({ onSaved }: { onSaved: () => void }) {
  const terms = useQuery({
    queryKey: ['tutor-application-terms'],
    queryFn: () => api<Array<{ id: string; type: string; version: string; title: string; content: string; acceptedAt: string | null; requiredForTutorApplication?: boolean }>>('/terms/current'),
  });
  const requiredTerms = terms.data?.data.filter((document) => document.requiredForTutorApplication) ?? [];
  const canSubmit = new Set(requiredTerms.map((document) => document.type)).size === 3
    && requiredTerms.every((document) => document.acceptedAt);

  return (
    <section className="mb-5 rounded-2xl bg-white p-5 shadow-card">
      <h2 className="font-bold text-forest-950">Required tutor policies</h2>
      <p className="mt-1 text-sm text-slate-600">Read and accept the current terms, tutor regulations, and code of conduct before submitting your application.</p>
      {terms.isLoading && <p className="mt-3 text-sm text-slate-500">Loading required policies...</p>}
      {terms.isError && <p role="alert" className="mt-3 text-sm text-red-700">{terms.error.message}</p>}
      {terms.data && <div className="mt-4"><CurrentTermsActions value={requiredTerms} onSaved={() => { onSaved(); void terms.refetch(); }} /></div>}
      {terms.isSuccess && !canSubmit && (
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          {requiredTerms.length < 3
            ? 'The administrator must publish all required tutor policies before you can submit.'
            : 'Accept each required policy above to enable application submission.'}
        </p>
      )}
      {canSubmit && <ApiForm title="Submit tutor application for administrator review" endpoint="/tutor/application/submit" fields={[]} onSaved={onSaved} submitLabel="Submit application" />}
    </section>
  );
}

function AdminTermsActions({ value, onSaved }: { value: unknown; onSaved: () => void }) {
  type Document = { id: string; type: string; version: string; title: string; content: string; publishedAt: string | null; _count: { acceptances: number } };
  const documents = Array.isArray(value) ? value as Document[] : [];
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError('');
    try {
      await api('/admin/terms', {
        method: 'POST',
        body: JSON.stringify({
          type: form.get('type'),
          version: form.get('version'),
          title: form.get('title'),
          content: form.get('content'),
          publish: form.get('publish') === 'on',
        }),
      });
      formElement.reset();
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not create terms document');
    } finally {
      setSaving(false);
    }
  };
  const publish = async (id: string, isPublished: boolean) => {
    setError('');
    try {
      await api(`/admin/terms/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ publish: !isPublished }) });
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not update publication status');
    }
  };
  return (
    <section className="mb-5 space-y-5">
      <form onSubmit={create} className="rounded-2xl bg-white p-5 shadow-card">
        <h2 className="font-bold text-forest-950">Create a real terms document</h2>
        <p className="mt-1 text-sm text-slate-600">Enter your approved policy text. Nothing is published automatically unless you choose it.</p>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <input name="type" required minLength={2} placeholder="Type: TERMS_AND_CONDITIONS, TUTOR_TERMS_AND_REGULATIONS, or CODE_OF_CONDUCT" className="rounded-lg border p-3" />
          <input name="version" required placeholder="Version" className="rounded-lg border p-3" />
          <input name="title" required minLength={2} placeholder="Title" className="rounded-lg border p-3 md:col-span-2" />
          <textarea name="content" required minLength={20} placeholder="Approved policy content" className="min-h-40 rounded-lg border p-3 md:col-span-2" />
          <label className="flex items-center gap-2 text-sm"><input name="publish" type="checkbox" /> Publish this version now</label>
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
        <button disabled={saving} className="mt-4 rounded-lg bg-forest-900 px-4 py-2 font-bold text-white">{saving ? 'Saving...' : 'Save terms document'}</button>
      </form>
      <section className="rounded-2xl bg-white p-5 shadow-card">
        <h2 className="font-bold text-forest-950">Terms document history</h2>
        {!documents.length && <p className="mt-3 text-sm text-slate-600">No terms documents have been created.</p>}
        {documents.map((document) => (
          <article key={document.id} className="mt-4 border-b pb-4 last:border-0">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><b>{document.title}</b><p className="text-sm text-slate-600">{document.type} · {document.version} · {document._count.acceptances} acceptances · {document.publishedAt ? 'Published' : 'Unpublished'}</p></div>
              <button onClick={() => void publish(document.id, Boolean(document.publishedAt))} className="rounded-lg border px-3 py-2 text-sm font-bold">{document.publishedAt ? 'Unpublish' : 'Publish'}</button>
            </div>
            <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{document.content}</p>
          </article>
        ))}
      </section>
    </section>
  );
}

function FamilyPaymentForm({ onSaved }: { onSaved: () => void }) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError('');
    try {
      const response = await api<{ checkoutUrl: string }>('/payments/initialize', {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(form.get('amount')),
          engagementId: String(form.get('engagementId') || '') || undefined,
        }),
      });
      onSaved();
      window.location.assign(response.data.checkoutUrl);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not initialize payment');
    } finally {
      setSaving(false);
    }
  };
  return (
    <form onSubmit={submit} className="mb-5 rounded-2xl border border-forest-900/5 bg-white p-5 shadow-card">
      <h2 className="font-bold text-forest-950">Pay securely with Chapa</h2>
      <div className="mt-3 flex flex-wrap gap-3">
        <input name="amount" type="number" min="0.01" step="0.01" required placeholder="Amount (ETB)" className="rounded-lg border p-3" />
        <input name="engagementId" placeholder="Engagement ID (optional)" className="rounded-lg border p-3" />
        <button disabled={saving} className="rounded-lg bg-forest-900 px-4 py-2 font-bold text-white">{saving ? 'Preparing...' : 'Continue to payment'}</button>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </form>
  );
}

function NotificationActions({ value, onSaved }: { value: unknown; onSaved: () => void }) {
  const items = (value as { items?: Array<{ id: string; readAt: string | null }> } | null)?.items ?? [];
  const [error, setError] = useState('');
  const markRead = async (id?: string) => {
    setError('');
    try {
      await api(id ? `/notifications/${encodeURIComponent(id)}/read` : '/notifications/read-all', { method: 'PUT' });
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not update notifications');
    }
  };
  if (!items.length) return null;
  return (
    <div className="mb-5 flex flex-wrap items-center gap-3">
      <button onClick={() => void markRead()} className="rounded-lg border border-forest-700 px-4 py-2 text-sm font-bold text-forest-800">Mark all as read</button>
      {items.filter((item) => !item.readAt).map((item) => <button key={item.id} onClick={() => void markRead(item.id)} className="rounded-lg bg-forest-100 px-3 py-2 text-sm text-forest-900">Mark notification read</button>)}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </div>
  );
}

function SupportStatusActions({ value, onSaved }: { value: unknown; onSaved: () => void }) {
  const items = Array.isArray(value) ? value as Array<{ id: string; subject: string; status: string }> : [];
  const [error, setError] = useState('');
  if (!items.length) return null;
  const update = async (id: string, status: string) => {
    setError('');
    try {
      await api(`/support/tickets/${encodeURIComponent(id)}/status`, { method: 'PUT', body: JSON.stringify({ status }) });
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not update ticket');
    }
  };
  return (
    <section className="mb-5 rounded-2xl bg-white p-5 shadow-card">
      <h2 className="font-bold text-forest-950">Manage support tickets</h2>
      <div className="mt-3 space-y-3">
        {items.map((item) => (
          <div key={item.id} className="flex flex-wrap items-center gap-3 border-b pb-3 last:border-0">
            <p className="mr-auto"><b>{item.subject}</b><span className="ml-2 text-sm text-slate-500">{item.status}</span></p>
            <select defaultValue={item.status} onChange={(event) => void update(item.id, event.target.value)} className="rounded-lg border bg-white p-2">
              <option value="OPEN">Open</option><option value="IN_PROGRESS">In progress</option>
              <option value="WAITING_FOR_RESPONSE">Waiting for response</option><option value="RESOLVED">Resolved</option><option value="CLOSED">Closed</option>
            </select>
          </div>
        ))}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </section>
  );
}

function SupportReplyActions({ value, onSaved }: { value: unknown; onSaved: () => void }) {
  type Ticket = { id: string; subject: string; status: string; messages: Array<{ id: string; content: string; createdAt: string }> };
  const items = Array.isArray(value) ? value as Ticket[] : [];
  const [errors, setErrors] = useState<Record<string, string>>({});
  const reply = async (event: FormEvent<HTMLFormElement>, ticketId: string) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    setErrors((current) => ({ ...current, [ticketId]: '' }));
    try {
      await api(`/support/tickets/${encodeURIComponent(ticketId)}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content: new FormData(formElement).get('content') }),
      });
      formElement.reset();
      onSaved();
    } catch (caught) {
      setErrors((current) => ({ ...current, [ticketId]: caught instanceof Error ? caught.message : 'Could not send reply' }));
    }
  };
  if (!items.length) return null;
  return (
    <section className="mb-5 space-y-3">
      {items.map((ticket) => (
        <article key={ticket.id} className="rounded-2xl bg-white p-5 shadow-card">
          <h2 className="font-bold text-forest-950">{ticket.subject} <span className="ml-2 text-sm font-medium text-slate-500">{ticket.status}</span></h2>
          {ticket.messages?.map((message) => <p key={message.id} className="mt-2 rounded-lg bg-slate-50 p-3 text-sm">{message.content} <time className="ml-2 text-xs text-slate-400">{new Date(message.createdAt).toLocaleString()}</time></p>)}
          <form onSubmit={(event) => void reply(event, ticket.id)} className="mt-3 flex gap-2">
            <input name="content" required maxLength={5000} className="min-w-0 flex-1 rounded-lg border p-3" placeholder="Write a reply..." />
            <button className="rounded-lg bg-forest-900 px-4 font-bold text-white">Reply</button>
          </form>
          {errors[ticket.id] && <p role="alert" className="mt-2 text-sm text-red-700">{errors[ticket.id]}</p>}
        </article>
      ))}
    </section>
  );
}

function TutorAssignmentActions({ value, onSaved }: { value: unknown; onSaved: () => void }) {
  type Assignment = { id: string; status: string };
  type Request = { id: string; student: { fullName: string }; subject: { name: string }; assignments: Assignment[] };
  const items = (value as { items?: Request[] } | null)?.items ?? [];
  const [error, setError] = useState('');
  const respond = async (id: string, status: 'ACCEPTED' | 'DECLINED') => {
    setError('');
    try {
      await api(`/assignments/${encodeURIComponent(id)}/status`, { method: 'PUT', body: JSON.stringify({ status }) });
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not respond to assignment');
    }
  };
  const assignments = items.flatMap((item) => item.assignments.map((assignment) => ({ ...assignment, student: item.student.fullName, subject: item.subject.name })));
  if (!assignments.length) return null;
  return (
    <section className="mb-5 rounded-2xl bg-white p-5 shadow-card">
      <h2 className="font-bold text-forest-950">Respond to tutor assignments</h2>
      <div className="mt-3 space-y-3">
        {assignments.map((assignment) => (
          <div key={assignment.id} className="flex flex-wrap items-center gap-3 border-b pb-3 last:border-0">
            <p className="mr-auto"><b>{assignment.student}</b> · {assignment.subject} <span className="ml-2 text-sm text-slate-500">{assignment.status}</span></p>
            {assignment.status === 'PROPOSED' && <>
              <button onClick={() => void respond(assignment.id, 'ACCEPTED')} className="rounded-lg bg-forest-900 px-3 py-2 text-sm font-bold text-white">Accept</button>
              <button onClick={() => void respond(assignment.id, 'DECLINED')} className="rounded-lg border px-3 py-2 text-sm font-bold">Decline</button>
            </>}
          </div>
        ))}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </section>
  );
}

function AdminRequestActions({ value, onSaved }: { value: unknown; onSaved: () => void }) {
  type Request = { id: string; status: string; student: { fullName: string }; subject: { name: string }; assignments?: Array<{ id: string; status: string }> };
  const items = (value as { items?: Request[] } | null)?.items ?? [];
  const tutors = useQuery({ queryKey: ['approved-tutors-admin'], queryFn: () => api<{ items: Array<{ id: string; user: { fullName: string } }> }>('/tutors?pageSize=100') });
  const [error, setError] = useState('');
  const activate = async (id: string) => {
    setError('');
    try {
      await api(`/admin/assignments/${encodeURIComponent(id)}/activate`, { method: 'POST' });
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not activate engagement');
    }
  };
  const assign = async (event: FormEvent<HTMLFormElement>, id: string) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError('');
    try {
      await api(`/admin/requests/${encodeURIComponent(id)}/assign`, { method: 'POST', body: JSON.stringify({ tutorId: String(form.get('tutorId')) }) });
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not assign tutor');
    }
  };
  if (!items.length) return null;
  return (
    <section className="mb-5 rounded-2xl bg-white p-5 shadow-card">
      <h2 className="font-bold text-forest-950">Assign approved tutors</h2>
      <div className="mt-3 space-y-3">
        {items.map((item) => (
          <div key={item.id} className="border-b pb-3 last:border-0">
            <form onSubmit={(event) => void assign(event, item.id)} className="flex flex-wrap items-center gap-3">
              <p className="mr-auto"><b>{item.student.fullName}</b> · {item.subject.name}<span className="ml-2 text-sm text-slate-500">{item.status}</span></p>
              <select name="tutorId" required className="rounded-lg border bg-white p-2"><option value="">Select tutor</option>{tutors.data?.data.items.map((tutor) => <option key={tutor.id} value={tutor.id}>{tutor.user.fullName}</option>)}</select>
              <button disabled={tutors.isLoading} className="rounded-lg bg-forest-900 px-3 py-2 text-sm font-bold text-white">Assign tutor</button>
            </form>
            {item.assignments?.map((assignment) => (
              <div key={assignment.id} className="mt-2 flex items-center justify-between rounded-lg bg-forest-50 p-3 text-sm">
                <span>Assignment status: <b>{assignment.status}</b></span>
                <button disabled={assignment.status !== 'ACTIVE'} onClick={() => void activate(assignment.id)} className="rounded-lg border border-forest-700 px-3 py-2 font-bold text-forest-800 disabled:cursor-not-allowed disabled:opacity-50">Activate confirmed engagement</button>
              </div>
            ))}
          </div>
        ))}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </section>
  );
}

function AdminPayoutActions({ value, onSaved }: { value: unknown; onSaved: () => void }) {
  type Balance = { tutorId: string; fullName: string; email: string; currency: string; available: string };
  type Payout = { id: string; amount: string; status: string; payoutReference: string | null; tutor: { user: { fullName: string; email: string } } };
  const data = value as { items?: Payout[]; balances?: Balance[] } | null;
  const items = data?.items ?? [];
  const balances = data?.balances ?? [];
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError('');
    try {
      await api('/admin/tutor-payouts', {
        method: 'POST',
        body: JSON.stringify({ tutorId: form.get('tutorId'), amount: Number(form.get('amount')) }),
      });
      formElement.reset();
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not create payout');
    } finally {
      setSaving(false);
    }
  };
  const update = async (event: FormEvent<HTMLFormElement>, payoutId: string) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError('');
    try {
      await api(`/admin/tutor-payouts/${encodeURIComponent(payoutId)}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status: form.get('status'), payoutReference: form.get('payoutReference') || undefined }),
      });
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not update payout');
    }
  };
  return (
    <section className="mb-5 space-y-5">
      <form onSubmit={create} className="rounded-2xl bg-white p-5 shadow-card">
        <h2 className="font-bold text-forest-950">Create payout from earned balance</h2>
        <p className="mt-1 text-sm text-slate-600">Available amounts are calculated from completed Chapa payments less reserved payouts.</p>
        <div className="mt-3 grid gap-3 md:grid-cols-[2fr_1fr_auto]">
          <select name="tutorId" required className="rounded-lg border bg-white p-3">
            <option value="">Select tutor</option>
            {balances.filter((balance) => Number(balance.available) > 0).map((balance) => <option key={balance.tutorId} value={balance.tutorId}>{balance.fullName} · {balance.available} {balance.currency}</option>)}
          </select>
          <input name="amount" type="number" min="0.01" step="0.01" required placeholder="Amount" className="rounded-lg border p-3" />
          <button disabled={saving} className="rounded-lg bg-forest-900 px-4 py-2 font-bold text-white">{saving ? 'Creating...' : 'Create payout'}</button>
        </div>
      </form>
      <section className="rounded-2xl bg-white p-5 shadow-card">
        <h2 className="font-bold text-forest-950">Payout records</h2>
        {!items.length && <p className="mt-3 text-sm text-slate-600">No payouts have been recorded.</p>}
        <div className="mt-3 space-y-3">
          {items.map((payout) => (
            <article key={payout.id} className="flex flex-wrap items-center gap-3 border-b pb-3 last:border-0">
              <p className="mr-auto"><b>{payout.tutor.user.fullName}</b> · {payout.amount} <span className="text-sm text-slate-500">{payout.status}{payout.payoutReference ? ` · Ref: ${payout.payoutReference}` : ''}</span></p>
              {['PENDING', 'PROCESSING'].includes(payout.status) && (
                <form onSubmit={(event) => void update(event, payout.id)} className="flex flex-wrap gap-2">
                  <select name="status" defaultValue={payout.status === 'PENDING' ? 'PROCESSING' : 'PAID'} className="rounded-lg border bg-white p-2">
                    {payout.status === 'PENDING' ? <><option value="PROCESSING">Processing</option><option value="FAILED">Failed</option></> : <><option value="PAID">Paid</option><option value="FAILED">Failed</option></>}
                  </select>
                  {payout.status === 'PROCESSING' && <input name="payoutReference" placeholder="Transfer reference (required for paid)" className="rounded-lg border p-2" />}
                  <button className="rounded-lg border px-3 py-2 text-sm font-bold">Update</button>
                </form>
              )}
            </article>
          ))}
        </div>
      </section>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    </section>
  );
}

function TutorEarningsPanel({ value }: { value: unknown }) {
  type Earning = { id: string; amount: string; currency: string; earnedAt: string };
  type Payout = { id: string; amount: string; status: string; payoutReference: string | null; createdAt: string };
  const data = value as { earnings?: Earning[]; payouts?: Payout[]; total?: string; available?: string; currency?: string } | null;
  const earnings = data?.earnings ?? [];
  const payouts = data?.payouts ?? [];
  return (
    <section className="mb-5 space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl bg-white p-5 shadow-card"><p className="text-sm text-slate-500">Total earned</p><p className="mt-2 text-2xl font-bold text-forest-950">{data?.total ?? '0'} {data?.currency ?? 'ETB'}</p></div>
        <div className="rounded-2xl bg-white p-5 shadow-card"><p className="text-sm text-slate-500">Available after pending payouts</p><p className="mt-2 text-2xl font-bold text-forest-950">{data?.available ?? '0'} {data?.currency ?? 'ETB'}</p></div>
      </div>
      <div className="rounded-2xl bg-white p-5 shadow-card">
        <h2 className="font-bold text-forest-950">Earnings from verified payments</h2>
        {!earnings.length && <p className="mt-3 text-sm text-slate-600">No earnings have been recorded from paid engagements.</p>}
        {earnings.map((earning) => <p key={earning.id} className="mt-3 flex justify-between border-b pb-2 text-sm"><span>{new Date(earning.earnedAt).toLocaleString()}</span><b>{earning.amount} {earning.currency}</b></p>)}
      </div>
      <div className="rounded-2xl bg-white p-5 shadow-card">
        <h2 className="font-bold text-forest-950">Payout history</h2>
        {!payouts.length && <p className="mt-3 text-sm text-slate-600">No payout records yet.</p>}
        {payouts.map((payout) => <p key={payout.id} className="mt-3 flex flex-wrap justify-between border-b pb-2 text-sm"><span>{new Date(payout.createdAt).toLocaleString()} · {payout.status}{payout.payoutReference ? ` · ${payout.payoutReference}` : ''}</span><b>{payout.amount} {data?.currency ?? 'ETB'}</b></p>)}
      </div>
    </section>
  );
}

function FamilyRequestActions({ value, onSaved }: { value: unknown; onSaved: () => void }) {
  type Request = { id: string; status: string; student: { fullName: string }; subject: { name: string } };
  const items = (value as { items?: Request[] } | null)?.items ?? [];
  const [error, setError] = useState('');
  const confirm = async (id: string, confirmed: boolean) => {
    setError('');
    try {
      await api(`/requests/${encodeURIComponent(id)}/family-confirmation`, {
        method: 'PUT',
        body: JSON.stringify({ confirmed }),
      });
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not confirm tutor assignment');
    }
  };
  const proposed = items.filter((item) => item.status === 'AWAITING_FAMILY_CONFIRMATION');
  if (!proposed.length) return null;
  return (
    <section className="mb-5 rounded-2xl bg-white p-5 shadow-card">
      <h2 className="font-bold text-forest-950">Confirm proposed tutors</h2>
      <div className="mt-3 space-y-3">
        {proposed.map((item) => (
          <div key={item.id} className="flex flex-wrap items-center gap-3 border-b pb-3 last:border-0">
            <p className="mr-auto"><b>{item.student.fullName}</b> · {item.subject.name}</p>
            <button onClick={() => void confirm(item.id, true)} className="rounded-lg bg-forest-900 px-3 py-2 text-sm font-bold text-white">Confirm</button>
            <button onClick={() => void confirm(item.id, false)} className="rounded-lg border px-3 py-2 text-sm font-bold">Decline</button>
          </div>
        ))}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </section>
  );
}

function FamilyLessonActions({ value, onSaved }: { value: unknown; onSaved: () => void }) {
  type Lesson = {
    id: string;
    scheduledStart: string;
    scheduledEnd: string;
    status: string;
    engagement: { student: { fullName: string }; tutor: { user: { fullName: string } }; request: { subject: { name: string } } };
  };
  const items = Array.isArray(value) ? value as Lesson[] : [];
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);

  const reschedule = async (event: FormEvent<HTMLFormElement>, lesson: Lesson) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(lesson.id);
    setErrors((current) => ({ ...current, [lesson.id]: '' }));
    try {
      await api(`/lessons/${encodeURIComponent(lesson.id)}/reschedule`, {
        method: 'PUT',
        body: JSON.stringify({
          scheduledStart: new Date(String(form.get('scheduledStart'))).toISOString(),
          scheduledEnd: new Date(String(form.get('scheduledEnd'))).toISOString(),
          reason: form.get('reason'),
        }),
      });
      onSaved();
    } catch (caught) {
      setErrors((current) => ({ ...current, [lesson.id]: caught instanceof Error ? caught.message : 'Could not request rescheduling' }));
    } finally {
      setSaving(null);
    }
  };

  if (!items.length) return <p className="mb-5 rounded-xl bg-white p-5 text-sm text-slate-600">No scheduled lessons are available to reschedule.</p>;
  return (
    <section className="mb-5 space-y-3">
      {items.filter((lesson) => !['CANCELLED', 'COMPLETED', 'MISSED'].includes(lesson.status)).map((lesson) => (
        <form key={lesson.id} onSubmit={(event) => void reschedule(event, lesson)} className="rounded-2xl bg-white p-5 shadow-card">
          <h2 className="font-bold text-forest-950">{lesson.engagement.student.fullName} · {lesson.engagement.request.subject.name}</h2>
          <p className="mt-1 text-sm text-slate-600">Tutor: {lesson.engagement.tutor.user.fullName} · {new Date(lesson.scheduledStart).toLocaleString()} · {lesson.status}</p>
          <div className="mt-3 grid gap-3 md:grid-cols-3">
            <label className="text-sm font-semibold">New start<input name="scheduledStart" type="datetime-local" required className="mt-1 w-full rounded-lg border p-3" /></label>
            <label className="text-sm font-semibold">New end<input name="scheduledEnd" type="datetime-local" required className="mt-1 w-full rounded-lg border p-3" /></label>
            <label className="text-sm font-semibold">Reason<input name="reason" minLength={2} required className="mt-1 w-full rounded-lg border p-3" /></label>
          </div>
          {errors[lesson.id] && <p role="alert" className="mt-3 text-sm text-red-700">{errors[lesson.id]}</p>}
          <button disabled={saving === lesson.id} className="mt-3 rounded-lg bg-forest-900 px-4 py-2 text-sm font-bold text-white">{saving === lesson.id ? 'Requesting...' : 'Request reschedule'}</button>
        </form>
      ))}
    </section>
  );
}

function FamilyReviewForm({ onSaved }: { onSaved: () => void }) {
  const tutors = useQuery({
    queryKey: ['family-engagements-for-reviews'],
    queryFn: () => api<Array<{ engagementId: string; status: string; tutor: { id: string; user: { fullName: string } } }>>('/family/tutors'),
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const engagementId = String(form.get('engagementId'));
    const engagement = tutors.data?.data.find((item) => item.engagementId === engagementId);
    if (!engagement) {
      setError('Select a valid completed engagement.');
      return;
    }
    const score = (name: string) => Number(form.get(name));
    setSaving(true);
    setError('');
    try {
      await api('/reviews', {
        method: 'POST',
        body: JSON.stringify({
          engagementId,
          tutorId: engagement.tutor.id,
          overall: score('overall'),
          teachingQuality: score('teachingQuality'),
          punctuality: score('punctuality'),
          communication: score('communication'),
          improvement: score('improvement'),
          feedback: String(form.get('feedback') || '') || undefined,
        }),
      });
      formElement.reset();
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not submit review');
    } finally {
      setSaving(false);
    }
  };
  const completed = tutors.data?.data.filter((item) => item.status === 'COMPLETED') ?? [];
  return (
    <form onSubmit={submit} className="mb-5 rounded-2xl bg-white p-5 shadow-card">
      <h2 className="font-bold text-forest-950">Review a completed tutoring engagement</h2>
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <label className="text-sm font-semibold md:col-span-3">Tutor and engagement<select name="engagementId" required className="mt-1 w-full rounded-lg border bg-white p-3"><option value="">Select completed engagement</option>{completed.map((item) => <option key={item.engagementId} value={item.engagementId}>{item.tutor.user.fullName}</option>)}</select></label>
        {['overall', 'teachingQuality', 'punctuality', 'communication', 'improvement'].map((name) => <label key={name} className="text-sm font-semibold">{name.replace(/([A-Z])/g, ' $1')}<select name={name} className="mt-1 w-full rounded-lg border bg-white p-3">{[5, 4, 3, 2, 1].map((score) => <option key={score} value={score}>{score}</option>)}</select></label>)}
        <label className="text-sm font-semibold md:col-span-3">Feedback<textarea name="feedback" className="mt-1 min-h-20 w-full rounded-lg border p-3" /></label>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      <button disabled={saving || tutors.isLoading || completed.length === 0} className="mt-4 rounded-lg bg-forest-900 px-4 py-2 font-bold text-white">{saving ? 'Submitting...' : 'Submit review'}</button>
    </form>
  );
}

function StudentEditors({ value, onSaved }: { value: unknown; onSaved: () => void }) {
  type Student = { id: string; fullName: string; gradeLevelId: string | null; schoolName: string | null; learningGoals: string | null; academicChallenges: string | null };
  const students = Array.isArray(value) ? value as Student[] : [];
  const gradeLevels = useQuery({ queryKey: ['grade-levels-students'], queryFn: () => api<Array<{ id: string; name: string }>>('/grade-levels') });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = async (event: FormEvent<HTMLFormElement>, studentId: string) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setErrors((current) => ({ ...current, [studentId]: '' }));
    try {
      await api(`/family/students/${encodeURIComponent(studentId)}`, {
        method: 'PUT',
        body: JSON.stringify({
          fullName: form.get('fullName'),
          gradeLevelId: String(form.get('gradeLevelId') || '') || null,
          schoolName: form.get('schoolName'),
          learningGoals: form.get('learningGoals'),
          academicChallenges: form.get('academicChallenges'),
        }),
      });
      onSaved();
    } catch (caught) {
      setErrors((current) => ({ ...current, [studentId]: caught instanceof Error ? caught.message : 'Could not update student' }));
    }
  };
  if (!students.length) return null;
  return (
    <section className="mb-5 rounded-2xl bg-white p-5 shadow-card">
      <h2 className="font-bold text-forest-950">Edit student profiles</h2>
      <div className="mt-4 space-y-4">
        {students.map((student) => (
          <form key={student.id} onSubmit={(event) => void save(event, student.id)} className="grid gap-3 border-b pb-4 last:border-0 md:grid-cols-2">
            <input name="fullName" required defaultValue={student.fullName} className="rounded-lg border p-3" aria-label="Student full name" />
            <select name="gradeLevelId" defaultValue={student.gradeLevelId ?? ''} className="rounded-lg border bg-white p-3" aria-label="Grade level">
              <option value="">No grade level</option>
              {gradeLevels.data?.data.map((level) => <option key={level.id} value={level.id}>{level.name}</option>)}
            </select>
            <input name="schoolName" defaultValue={student.schoolName ?? ''} placeholder="School name" className="rounded-lg border p-3" />
            <textarea name="learningGoals" defaultValue={student.learningGoals ?? ''} placeholder="Learning goals" className="rounded-lg border p-3" />
            <textarea name="academicChallenges" defaultValue={student.academicChallenges ?? ''} placeholder="Academic challenges" className="rounded-lg border p-3" />
            <div><button className="rounded-lg bg-forest-900 px-4 py-2 font-bold text-white">Save {student.fullName}</button>{errors[student.id] && <p role="alert" className="mt-2 text-sm text-red-700">{errors[student.id]}</p>}</div>
          </form>
        ))}
      </div>
    </section>
  );
}

function ProgressReportForm({ onSaved }: { onSaved: () => void }) {
  const engagements = useQuery({
    queryKey: ['tutor-progress-engagements'],
    queryFn: () => api<Array<{ engagementId: string; fullName: string; subject: { name: string } }>>('/tutor/students'),
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError('');
    try {
      await api(`/engagements/${encodeURIComponent(String(form.get('engagementId')))}/progress`, {
        method: 'POST',
        body: JSON.stringify({
          title: form.get('title'),
          summary: form.get('summary'),
          strengths: form.get('strengths') || undefined,
          improvements: form.get('improvements') || undefined,
          reportingPeriod: form.get('reportingPeriod') || undefined,
          topicsCovered: form.get('topicsCovered') || undefined,
          homeworkCompletion: form.get('homeworkCompletion') || undefined,
          attendanceSummary: form.get('attendanceSummary') || undefined,
          performanceAssessment: form.get('performanceAssessment') || undefined,
          recommendations: form.get('recommendations') || undefined,
          nextObjectives: form.get('nextObjectives') || undefined,
        }),
      });
      formElement.reset();
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not create progress report');
    } finally {
      setSaving(false);
    }
  };
  return (
    <form onSubmit={submit} className="mb-5 rounded-2xl bg-white p-5 shadow-card">
      <h2 className="font-bold text-forest-950">Create student progress report</h2>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <select name="engagementId" required className="rounded-lg border bg-white p-3"><option value="">Select student</option>{engagements.data?.data.map((item) => <option key={item.engagementId} value={item.engagementId}>{item.fullName} · {item.subject.name}</option>)}</select>
        <input name="reportingPeriod" placeholder="Reporting period" className="rounded-lg border p-3" />
        <input name="title" required minLength={2} placeholder="Report title" className="rounded-lg border p-3" />
        <input name="topicsCovered" placeholder="Topics covered" className="rounded-lg border p-3" />
        <textarea name="summary" required minLength={2} placeholder="Summary" className="min-h-20 rounded-lg border p-3 md:col-span-2" />
        <textarea name="strengths" placeholder="Strengths" className="min-h-20 rounded-lg border p-3" />
        <textarea name="improvements" placeholder="Areas to improve" className="min-h-20 rounded-lg border p-3" />
        <textarea name="homeworkCompletion" placeholder="Homework completion" className="min-h-20 rounded-lg border p-3" />
        <textarea name="attendanceSummary" placeholder="Attendance summary" className="min-h-20 rounded-lg border p-3" />
        <textarea name="performanceAssessment" placeholder="Performance assessment" className="min-h-20 rounded-lg border p-3" />
        <textarea name="recommendations" placeholder="Recommendations" className="min-h-20 rounded-lg border p-3" />
        <textarea name="nextObjectives" placeholder="Next objectives" className="min-h-20 rounded-lg border p-3" />
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      <button disabled={saving || engagements.isLoading} className="mt-4 rounded-lg bg-forest-900 px-4 py-2 font-bold text-white">{saving ? 'Saving...' : 'Save progress report'}</button>
    </form>
  );
}

function TutorProfileForm({ value, onSaved }: { value: unknown; onSaved: () => void }) {
  type Profile = {
    user?: { fullName?: string; phone?: string };
    address?: string | null;
    city?: string | null;
    biography?: string | null;
    teachingMethodology?: string | null;
    experienceYears?: number | null;
    hourlyRate?: string | number | null;
    preferredLocation?: string | null;
    teachingLanguages?: string[];
    gradeLevels?: string[];
    subjects?: Array<{ subjectId: string }>;
  };
  const profile = value as Profile | null;
  const subjects = useQuery({ queryKey: ['tutor-profile-subjects'], queryFn: () => api<Array<{ id: string; name: string }>>('/subjects') });
  const levels = useQuery({ queryKey: ['tutor-profile-grades'], queryFn: () => api<Array<{ id: string; name: string }>>('/grade-levels') });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError('');
    try {
      await api('/tutor/profile', {
        method: 'PUT',
        body: JSON.stringify({
          fullName: form.get('fullName'),
          phone: form.get('phone'),
          address: form.get('address'),
          city: form.get('city'),
          biography: form.get('biography'),
          teachingMethodology: form.get('teachingMethodology'),
          preferredLocation: form.get('preferredLocation'),
          experienceYears: form.get('experienceYears') ? Number(form.get('experienceYears')) : undefined,
          hourlyRate: form.get('hourlyRate') ? Number(form.get('hourlyRate')) : undefined,
          subjectIds: form.getAll('subjectIds'),
          teachingLanguages: String(form.get('teachingLanguages') || '').split(',').map((language) => language.trim()).filter(Boolean),
          gradeLevels: form.getAll('gradeLevels'),
        }),
      });
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save tutor profile');
    } finally {
      setSaving(false);
    }
  };
  return (
    <form onSubmit={submit} className="mb-5 rounded-2xl bg-white p-5 shadow-card">
      <h2 className="font-bold text-forest-950">Tutor profile and teaching preferences</h2>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <input name="fullName" defaultValue={profile?.user?.fullName ?? ''} required placeholder="Full name" className="rounded-lg border p-3" />
        <input name="phone" defaultValue={profile?.user?.phone ?? ''} placeholder="Phone" className="rounded-lg border p-3" />
        <input name="city" defaultValue={profile?.city ?? ''} placeholder="City" className="rounded-lg border p-3" />
        <input name="address" defaultValue={profile?.address ?? ''} placeholder="Address" className="rounded-lg border p-3" />
        <input name="preferredLocation" defaultValue={profile?.preferredLocation ?? ''} placeholder="Preferred teaching location" className="rounded-lg border p-3" />
        <input name="experienceYears" type="number" min="0" defaultValue={profile?.experienceYears ?? ''} placeholder="Years of experience" className="rounded-lg border p-3" />
        <input name="hourlyRate" type="number" min="0.01" step="0.01" defaultValue={profile?.hourlyRate ?? ''} placeholder="Hourly rate" className="rounded-lg border p-3" />
        <input name="teachingLanguages" defaultValue={profile?.teachingLanguages?.join(', ') ?? ''} placeholder="Teaching languages, comma-separated" className="rounded-lg border p-3" />
        <textarea name="biography" defaultValue={profile?.biography ?? ''} placeholder="Biography" className="min-h-24 rounded-lg border p-3 md:col-span-2" />
        <textarea name="teachingMethodology" defaultValue={profile?.teachingMethodology ?? ''} placeholder="Teaching methodology" className="min-h-24 rounded-lg border p-3 md:col-span-2" />
        <fieldset className="md:col-span-2">
          <legend className="text-sm font-bold">Subjects taught</legend>
          <div className="mt-2 flex flex-wrap gap-2">{subjects.data?.data.map((subject) => <label key={subject.id} className="rounded-lg border px-3 py-2 text-sm"><input name="subjectIds" type="checkbox" value={subject.id} defaultChecked={profile?.subjects?.some((item) => item.subjectId === subject.id)} className="mr-2" />{subject.name}</label>)}</div>
        </fieldset>
        <fieldset className="md:col-span-2">
          <legend className="text-sm font-bold">Grade levels</legend>
          <div className="mt-2 flex flex-wrap gap-2">{levels.data?.data.map((level) => <label key={level.id} className="rounded-lg border px-3 py-2 text-sm"><input name="gradeLevels" type="checkbox" value={level.name} defaultChecked={profile?.gradeLevels?.includes(level.name)} className="mr-2" />{level.name}</label>)}</div>
        </fieldset>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      <button disabled={saving} className="mt-4 rounded-lg bg-forest-900 px-4 py-2 font-bold text-white">{saving ? 'Saving...' : 'Save tutor profile'}</button>
    </form>
  );
}

function GradeLevelManager({ onSaved }: { onSaved: () => void }) {
  const levels = useQuery({ queryKey: ['grade-levels-admin'], queryFn: () => api<Array<{ id: string; name: string }>>('/grade-levels') });
  const [error, setError] = useState('');
  const save = async (event: FormEvent<HTMLFormElement>, id: string) => {
    event.preventDefault();
    const name = new FormData(event.currentTarget).get('name');
    setError('');
    try {
      await api(`/admin/grade-levels/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ name }) });
      onSaved();
      await levels.refetch();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not update grade level');
    }
  };
  return (
    <section className="mb-5 rounded-2xl bg-white p-5 shadow-card">
      <h2 className="font-bold text-forest-950">Manage grade levels</h2>
      <ApiForm title="Add grade level" endpoint="/admin/grade-levels" fields={[{ name: 'name', label: 'Grade level', required: true }]} onSaved={async () => { onSaved(); await levels.refetch(); }} />
      <div className="mt-3 space-y-2">
        {levels.data?.data.map((level) => <form key={level.id} onSubmit={(event) => void save(event, level.id)} className="flex gap-2">
          <input name="name" required defaultValue={level.name} className="rounded-lg border p-2" />
          <button className="rounded-lg border px-3 py-2 text-sm font-bold">Update</button>
        </form>)}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </section>
  );
}

function AdminSubjectActions({ value, onSaved }: { value: unknown; onSaved: () => void }) {
  type Subject = { id: string; name: string; category: string | null; description: string | null; active: boolean };
  const subjects = Array.isArray(value) ? value as Subject[] : [];
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = async (event: FormEvent<HTMLFormElement>, subject: Subject) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setErrors((current) => ({ ...current, [subject.id]: '' }));
    try {
      await api(`/admin/subjects/${encodeURIComponent(subject.id)}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: form.get('name'),
          category: form.get('category') || undefined,
          description: form.get('description') || undefined,
          active: form.get('active') === 'on',
        }),
      });
      onSaved();
    } catch (caught) {
      setErrors((current) => ({ ...current, [subject.id]: caught instanceof Error ? caught.message : 'Could not update subject' }));
    }
  };
  return (
    <section className="mb-5 rounded-2xl bg-white p-5 shadow-card">
      <h2 className="font-bold text-forest-950">Edit subjects</h2>
      {!subjects.length && <p className="mt-3 text-sm text-slate-600">No subjects are recorded.</p>}
      <div className="mt-4 space-y-4">
        {subjects.map((subject) => (
          <form key={subject.id} onSubmit={(event) => void save(event, subject)} className="grid gap-3 border-b pb-4 last:border-0 md:grid-cols-2">
            <input name="name" required minLength={2} defaultValue={subject.name} className="rounded-lg border p-3" aria-label="Subject name" />
            <input name="category" defaultValue={subject.category ?? ''} placeholder="Category" className="rounded-lg border p-3" />
            <textarea name="description" defaultValue={subject.description ?? ''} placeholder="Description" className="rounded-lg border p-3 md:col-span-2" />
            <label className="flex items-center gap-2 text-sm"><input name="active" type="checkbox" defaultChecked={subject.active} /> Available for new requests</label>
            <div><button className="rounded-lg bg-forest-900 px-4 py-2 text-sm font-bold text-white">Save subject</button>{errors[subject.id] && <p role="alert" className="mt-2 text-sm text-red-700">{errors[subject.id]}</p>}</div>
          </form>
        ))}
      </div>
    </section>
  );
}

function TutorLessonTools({ value, onSaved }: { value: unknown; onSaved: () => void }) {
  type Lesson = { id: string; scheduledStart: string; status: string; note?: { content: string } | null; engagement: { student: { fullName: string }; request: { subject: { name: string } } } };
  const items = Array.isArray(value) ? value as Lesson[] : [];
  const engagements = useQuery({ queryKey: ['tutor-active-students'], queryFn: () => api<Array<{ engagementId: string; fullName: string }>>('/tutor/students') });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [seriesSaving, setSeriesSaving] = useState(false);
  const schedule = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const engagementId = String(form.get('engagementId'));
    setSaving(true);
    setError('');
    try {
      await api(`/engagements/${encodeURIComponent(engagementId)}/lessons`, {
        method: 'POST',
        body: JSON.stringify({
          scheduledStart: new Date(String(form.get('scheduledStart'))).toISOString(),
          scheduledEnd: new Date(String(form.get('scheduledEnd'))).toISOString(),
          location: String(form.get('location') || '') || undefined,
        }),
      });
      formElement.reset();
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not schedule lesson');
    } finally {
      setSaving(false);
    }
  };
  const attendance = async (id: string, status: 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED') => {
    setError('');
    try {
      await api(`/lessons/${encodeURIComponent(id)}/attendance`, { method: 'PUT', body: JSON.stringify({ status }) });
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not record attendance');
    }
  };
  const updateLesson = async (event: FormEvent<HTMLFormElement>, id: string) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError('');
    try {
      await api(`/lessons/${encodeURIComponent(id)}/status`, {
        method: 'PUT',
        body: JSON.stringify({
          status: form.get('status'),
          topicsCovered: form.get('topicsCovered') || undefined,
          performance: form.get('performance') || undefined,
        }),
      });
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not update lesson');
    }
  };
  const saveNote = async (event: FormEvent<HTMLFormElement>, id: string) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError('');
    try {
      await api(`/lessons/${encodeURIComponent(id)}/note`, { method: 'PUT', body: JSON.stringify({ content: form.get('content') }) });
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save lesson note');
    }
  };
  const createSeries = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSeriesSaving(true);
    setError('');
    try {
      const startAt = new Date(String(form.get('startAt')));
      const endAt = new Date(String(form.get('endAt')));
      await api(`/engagements/${encodeURIComponent(String(form.get('engagementId')))}/series`, {
        method: 'POST',
        body: JSON.stringify({
          title: form.get('title'),
          startAt: startAt.toISOString(),
          endAt: endAt.toISOString(),
          recurrenceRule: form.get('recurrenceRule'),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        }),
      });
      formElement.reset();
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not create recurring series');
    } finally {
      setSeriesSaving(false);
    }
  };
  return (
    <section className="mb-5 space-y-5">
      <form onSubmit={schedule} className="rounded-2xl bg-white p-5 shadow-card">
        <h2 className="font-bold text-forest-950">Schedule a lesson</h2>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <select name="engagementId" required className="rounded-lg border bg-white p-3"><option value="">Select student</option>{engagements.data?.data.map((item) => <option key={item.engagementId} value={item.engagementId}>{item.fullName}</option>)}</select>
          <input name="location" placeholder="Lesson location" className="rounded-lg border p-3" />
          <label className="text-sm font-semibold">Start<input name="scheduledStart" type="datetime-local" required className="mt-1 w-full rounded-lg border p-3" /></label>
          <label className="text-sm font-semibold">End<input name="scheduledEnd" type="datetime-local" required className="mt-1 w-full rounded-lg border p-3" /></label>
        </div>
        <button disabled={saving || engagements.isLoading} className="mt-4 rounded-lg bg-forest-900 px-4 py-2 font-bold text-white">{saving ? 'Scheduling...' : 'Schedule lesson'}</button>
      </form>
      <form onSubmit={createSeries} className="rounded-2xl bg-white p-5 shadow-card">
        <h2 className="font-bold text-forest-950">Create a recurring lesson series</h2>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <select name="engagementId" required className="rounded-lg border bg-white p-3"><option value="">Select student</option>{engagements.data?.data.map((item) => <option key={item.engagementId} value={item.engagementId}>{item.fullName}</option>)}</select>
          <input name="title" required minLength={2} placeholder="Series title" className="rounded-lg border p-3" />
          <label className="text-sm font-semibold">First lesson start<input name="startAt" type="datetime-local" required className="mt-1 w-full rounded-lg border p-3" /></label>
          <label className="text-sm font-semibold">First lesson end<input name="endAt" type="datetime-local" required className="mt-1 w-full rounded-lg border p-3" /></label>
          <input name="recurrenceRule" required placeholder="RRULE, e.g. FREQ=WEEKLY;COUNT=8" className="rounded-lg border p-3 md:col-span-2" />
        </div>
        <button disabled={seriesSaving || engagements.isLoading} className="mt-4 rounded-lg bg-forest-900 px-4 py-2 font-bold text-white">{seriesSaving ? 'Saving...' : 'Save recurring series'}</button>
      </form>
      {items.length > 0 && (
        <section className="rounded-2xl bg-white p-5 shadow-card">
          <h2 className="font-bold text-forest-950">Manage lessons and attendance</h2>
          <div className="mt-3 space-y-3">
            {items.map((lesson) => <article key={lesson.id} className="border-b pb-4 last:border-0">
              <p><b>{lesson.engagement.student.fullName}</b> · {lesson.engagement.request.subject.name}<span className="ml-2 text-sm text-slate-500">{new Date(lesson.scheduledStart).toLocaleString()} · {lesson.status}</span></p>
              <div className="mt-3 flex flex-wrap gap-2">
                <select aria-label={`Attendance for ${lesson.engagement.student.fullName}`} defaultValue="" onChange={(event) => { if (event.target.value) void attendance(lesson.id, event.target.value as 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED'); }} className="rounded-lg border bg-white p-2">
                  <option value="">Mark attendance</option><option value="PRESENT">Present</option><option value="ABSENT">Absent</option><option value="LATE">Late</option><option value="EXCUSED">Excused</option>
                </select>
              </div>
              <form onSubmit={(event) => void updateLesson(event, lesson.id)} className="mt-3 grid gap-2 md:grid-cols-[1fr_1fr_1fr_auto]">
                <select name="status" defaultValue={lesson.status} className="rounded-lg border bg-white p-2"><option value="CONFIRMED">Confirmed</option><option value="IN_PROGRESS">In progress</option><option value="COMPLETED">Completed</option><option value="CANCELLED">Cancelled</option><option value="MISSED">Missed</option><option value="RESCHEDULED">Rescheduled</option></select>
                <input name="topicsCovered" placeholder="Topics covered" className="rounded-lg border p-2" />
                <input name="performance" placeholder="Performance notes" className="rounded-lg border p-2" />
                <button className="rounded-lg border px-3 py-2 text-sm font-bold">Update</button>
              </form>
              <form onSubmit={(event) => void saveNote(event, lesson.id)} className="mt-2 flex gap-2">
                <textarea name="content" required defaultValue={lesson.note?.content ?? ''} placeholder="Private lesson note" className="min-h-12 flex-1 rounded-lg border p-2" />
                <button className="self-end rounded-lg border px-3 py-2 text-sm font-bold">Save note</button>
              </form>
            </article>)}
          </div>
        </section>
      )}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    </section>
  );
}

function MessagesPanel({ value }: { value: unknown }) {
  type Conversation = { id: string; participants: Array<{ user: { id: string; fullName: string } }> };
  type Message = { id: string; sender: { fullName: string }; content: string; sentAt: string };
  type Contact = { id: string; fullName: string; role: string };
  const conversations = Array.isArray(value) ? value as Conversation[] : [];
  const queryClient = useQueryClient();
  const contacts = useQuery({ queryKey: ['message-contacts'], queryFn: () => api<Contact[]>('/contacts') });
  const [conversationId, setConversationId] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [creating, setCreating] = useState(false);
  const messages = useQuery({
    queryKey: ['conversation-messages', conversationId],
    queryFn: () => api<Message[]>(`/conversations/${encodeURIComponent(conversationId)}/messages`),
    enabled: Boolean(conversationId),
    refetchInterval: 5000,
  });
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSending(true);
    setError('');
    try {
      await api(`/conversations/${encodeURIComponent(conversationId)}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content: form.get('content') }),
      });
      formElement.reset();
      await messages.refetch();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not send message');
    } finally {
      setSending(false);
    }
  };
  const startConversation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    setCreating(true);
    setError('');
    try {
      const response = await api<Conversation>('/conversations', {
        method: 'POST',
        body: JSON.stringify({ participantId: new FormData(formElement).get('participantId') }),
      });
      setConversationId(response.data.id);
      await queryClient.invalidateQueries({ queryKey: ['dashboard-module'] });
      formElement.reset();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not start conversation');
    } finally {
      setCreating(false);
    }
  };
  return (
    <section className="mb-5 rounded-2xl bg-white p-5 shadow-card">
      <h2 className="font-bold text-forest-950">Messages</h2>
      {contacts.data?.data.length ? (
        <form onSubmit={startConversation} className="mt-3 flex flex-wrap gap-2">
          <select name="participantId" required className="min-w-60 rounded-lg border bg-white p-3">
            <option value="">Start a conversation with...</option>
            {contacts.data.data.map((contact) => <option key={contact.id} value={contact.id}>{contact.fullName} · {contact.role.replaceAll('_', ' ')}</option>)}
          </select>
          <button disabled={creating} className="rounded-lg bg-forest-900 px-4 py-2 font-bold text-white">{creating ? 'Opening...' : 'Start conversation'}</button>
        </form>
      ) : <p className="mt-3 text-sm text-slate-600">No approved contacts are available yet.</p>}
      {conversations.length > 0 ? (
        <label className="mt-3 block max-w-xl text-sm font-semibold">Conversation
          <select value={conversationId} onChange={(event) => setConversationId(event.target.value)} className="mt-1 w-full rounded-lg border bg-white p-3">
            <option value="">Select a conversation</option>
            {conversations.map((conversation) => <option key={conversation.id} value={conversation.id}>{conversation.participants.map((participant) => participant.user.fullName).join(' · ')}</option>)}
          </select>
        </label>
      ) : <p className="mt-3 text-sm text-slate-600">No conversations yet.</p>}
      {conversationId && (
        <>
          <div className="mt-4 max-h-80 space-y-3 overflow-y-auto rounded-lg bg-slate-50 p-4">
            {messages.isLoading && <p className="text-sm text-slate-500">Loading messages...</p>}
            {messages.isError && <p role="alert" className="text-sm text-red-700">{messages.error.message}</p>}
            {messages.data?.data.map((message) => <article key={message.id} className="rounded-lg bg-white p-3"><p className="text-xs font-bold text-forest-700">{message.sender.fullName} · {new Date(message.sentAt).toLocaleString()}</p><p className="mt-1 whitespace-pre-wrap text-sm">{message.content}</p></article>)}
          </div>
          <form onSubmit={submit} className="mt-3 flex gap-2">
            <input name="content" maxLength={5000} required className="min-w-0 flex-1 rounded-lg border p-3" placeholder="Write a message..." />
            <button disabled={sending} className="rounded-lg bg-forest-900 px-4 font-bold text-white">{sending ? 'Sending...' : 'Send'}</button>
          </form>
        </>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </section>
  );
}

function HomeworkActions({ role, value, onSaved }: { role: AuthUser['role']; value: unknown; onSaved: () => void }) {
  type Submission = { id: string; grade: string | null };
  type Homework = { id: string; title: string; submissions?: Submission[] };
  const items = Array.isArray(value) ? value as Homework[] : [];
  const lessons = useQuery({
    queryKey: ['tutor-lessons-for-homework'],
    queryFn: () => api<Array<{ id: string; scheduledStart: string; engagement: { student: { fullName: string } } }>>('/tutor/lessons'),
    enabled: role === 'TUTOR',
  });
  const students = useQuery({
    queryKey: ['family-students-for-homework'],
    queryFn: () => api<Array<{ id: string; fullName: string }>>('/family/students'),
    enabled: role === 'FAMILY',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submitHomework = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError('');
    try {
      await api(`/lessons/${encodeURIComponent(String(form.get('lessonId')))}/homework`, {
        method: 'POST',
        body: JSON.stringify({
          title: form.get('title'),
          description: String(form.get('description') || '') || undefined,
          dueAt: form.get('dueAt') ? new Date(String(form.get('dueAt'))).toISOString() : undefined,
        }),
      });
      formElement.reset();
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not create homework');
    } finally {
      setSaving(false);
    }
  };

  const submitWork = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError('');
    try {
      await api(`/homework/${encodeURIComponent(String(form.get('homeworkId')))}/submissions`, {
        method: 'POST',
        body: JSON.stringify({ studentId: form.get('studentId'), content: form.get('content') }),
      });
      formElement.reset();
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not submit homework');
    } finally {
      setSaving(false);
    }
  };

  const grade = async (event: FormEvent<HTMLFormElement>, id: string) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError('');
    try {
      await api(`/homework/submissions/${encodeURIComponent(id)}/grade`, {
        method: 'PUT',
        body: JSON.stringify({ grade: form.get('grade'), feedback: form.get('feedback') || undefined }),
      });
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not grade submission');
    }
  };

  return (
    <section className="mb-5 space-y-5">
      {role === 'TUTOR' ? (
        <form onSubmit={submitHomework} className="rounded-2xl bg-white p-5 shadow-card">
          <h2 className="font-bold text-forest-950">Assign homework to a lesson</h2>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <select name="lessonId" required className="rounded-lg border bg-white p-3"><option value="">Select lesson</option>{lessons.data?.data.map((lesson) => <option key={lesson.id} value={lesson.id}>{lesson.engagement.student.fullName} · {new Date(lesson.scheduledStart).toLocaleDateString()}</option>)}</select>
            <input name="title" required minLength={2} placeholder="Homework title" className="rounded-lg border p-3" />
            <input name="dueAt" type="datetime-local" className="rounded-lg border p-3" />
            <textarea name="description" placeholder="Instructions" className="min-h-20 rounded-lg border p-3" />
          </div>
          <button disabled={saving || lessons.isLoading} className="mt-4 rounded-lg bg-forest-900 px-4 py-2 font-bold text-white">{saving ? 'Saving...' : 'Assign homework'}</button>
        </form>
      ) : (
        <form onSubmit={submitWork} className="rounded-2xl bg-white p-5 shadow-card">
          <h2 className="font-bold text-forest-950">Submit homework</h2>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <select name="homeworkId" required className="rounded-lg border bg-white p-3"><option value="">Select assignment</option>{items.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select>
            <select name="studentId" required className="rounded-lg border bg-white p-3"><option value="">Select student</option>{students.data?.data.map((student) => <option key={student.id} value={student.id}>{student.fullName}</option>)}</select>
            <textarea name="content" className="min-h-20 rounded-lg border p-3 md:col-span-2" placeholder="Answer or submission link" />
          </div>
          <button disabled={saving || students.isLoading || items.length === 0} className="mt-4 rounded-lg bg-forest-900 px-4 py-2 font-bold text-white">{saving ? 'Submitting...' : 'Submit homework'}</button>
        </form>
      )}
      {role === 'TUTOR' && items.some((item) => item.submissions?.length) && (
        <section className="rounded-2xl bg-white p-5 shadow-card">
          <h2 className="font-bold text-forest-950">Review homework submissions</h2>
          <div className="mt-3 space-y-3">
            {items.flatMap((item) => (item.submissions ?? []).map((submission) => (
              <form key={submission.id} onSubmit={(event) => void grade(event, submission.id)} className="flex flex-wrap gap-2 border-b pb-3 last:border-0">
                <p className="mr-auto min-w-32"><b>{item.title}</b><span className="ml-2 text-sm text-slate-500">{submission.grade ?? 'Not graded'}</span></p>
                <input name="grade" required defaultValue={submission.grade ?? ''} placeholder="Grade" className="rounded-lg border p-2" />
                <input name="feedback" placeholder="Feedback" className="rounded-lg border p-2" />
                <button className="rounded-lg bg-forest-900 px-3 py-2 text-sm font-bold text-white">Save grade</button>
              </form>
            )))}
          </div>
        </section>
      )}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    </section>
  );
}

type AvailabilitySlot = { dayOfWeek: number; startTime: string; endTime: string };

function AvailabilityEditor({ value, onSaved }: { value: unknown; onSaved: () => void }) {
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (Array.isArray(value)) {
      setSlots(value.map((item) => {
        const slot = item as AvailabilitySlot;
        return { dayOfWeek: slot.dayOfWeek, startTime: slot.startTime, endTime: slot.endTime };
      }));
    }
  }, [value]);
  const update = (index: number, patch: Partial<AvailabilitySlot>) => {
    setSlots((current) => current.map((slot, position) => position === index ? { ...slot, ...patch } : slot));
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api('/tutor/availability', { method: 'PUT', body: JSON.stringify({ slots }) });
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save availability');
    } finally {
      setSaving(false);
    }
  };
  return (
    <form onSubmit={submit} className="mb-5 rounded-2xl bg-white p-5 shadow-card">
      <h2 className="font-bold text-forest-950">Manage weekly availability</h2>
      <div className="mt-3 space-y-3">
        {slots.map((slot, index) => (
          <div key={`${index}-${slot.dayOfWeek}`} className="flex flex-wrap items-center gap-2">
            <select value={slot.dayOfWeek} onChange={(event) => update(index, { dayOfWeek: Number(event.target.value) })} className="rounded-lg border bg-white p-2">
              {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((day, value) => <option key={day} value={value}>{day}</option>)}
            </select>
            <input type="time" value={slot.startTime} onChange={(event) => update(index, { startTime: event.target.value })} required className="rounded-lg border p-2" />
            <input type="time" value={slot.endTime} onChange={(event) => update(index, { endTime: event.target.value })} required className="rounded-lg border p-2" />
            <button type="button" onClick={() => setSlots((current) => current.filter((_, position) => position !== index))} className="text-sm text-red-700">Remove</button>
          </div>
        ))}
      </div>
      <div className="mt-4 flex gap-2">
        <button type="button" onClick={() => setSlots((current) => [...current, { dayOfWeek: 1, startTime: '09:00', endTime: '10:00' }])} className="rounded-lg border px-3 py-2 text-sm font-bold">Add time slot</button>
        <button disabled={saving} className="rounded-lg bg-forest-900 px-4 py-2 font-bold text-white">{saving ? 'Saving...' : 'Save availability'}</button>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </form>
  );
}

export function DashboardActions({
  user,
  module,
  value,
  onSaved,
}: {
  user: AuthUser;
  module: string;
  value: unknown;
  onSaved: () => void;
}) {
  if (user.role === 'FAMILY') {
    if (module === 'overview') return <ApiForm title="Update family profile" endpoint="/family/profile" method="PUT" fields={[
      { name: 'fullName', label: 'Full name' }, { name: 'phone', label: 'Phone' }, { name: 'address', label: 'Address' },
      { name: 'city', label: 'City' }, { name: 'subCity', label: 'Sub-city or area' },
    ]} onSaved={onSaved} />;
    if (module === 'requests') return <>
      <FamilyRequestForm onSaved={onSaved} />
      <FamilyRequestActions value={value} onSaved={onSaved} />
    </>;
    if (module === 'lessons') return <FamilyLessonActions value={value} onSaved={onSaved} />;
    if (module === 'students') return <StudentEditors value={value} onSaved={onSaved} />;
    if (module === 'payments') return <FamilyPaymentForm onSaved={onSaved} />;
    if (module === 'reviews') return <FamilyReviewForm onSaved={onSaved} />;
    if (module === 'homework') return <HomeworkActions role="FAMILY" value={value} onSaved={onSaved} />;
    if (module === 'notifications') return <NotificationActions value={value} onSaved={onSaved} />;
    if (module === 'messages') return <MessagesPanel value={value} />;
    if (module === 'terms') return <CurrentTermsActions value={value} onSaved={onSaved} />;
    if (module === 'support') return <>
      <ApiForm title="Open a support ticket" endpoint="/support/tickets" fields={[
        { name: 'category', label: 'Category', type: 'select', required: true, options: [
          { value: 'PAYMENT_PROBLEM', label: 'Payment problem' }, { value: 'TUTOR_COMPLAINT', label: 'Tutor complaint' },
          { value: 'FAMILY_COMPLAINT', label: 'Family complaint' }, { value: 'SCHEDULE_ISSUE', label: 'Schedule issue' },
          { value: 'TECHNICAL_ISSUE', label: 'Technical issue' }, { value: 'OTHER', label: 'Other' },
        ] },
        { name: 'subject', label: 'Subject', required: true },
        { name: 'description', label: 'Description', type: 'textarea', required: true },
      ]} onSaved={onSaved} />
      <SupportReplyActions value={value} onSaved={onSaved} />
    </>;
  }
  if (user.role === 'TUTOR') {
    if (module === 'onboarding') {
      const applicationStatus = (value as { applicationStatus?: string } | null)?.applicationStatus ?? 'DRAFT';
      const canSubmit = ['DRAFT', 'ADDITIONAL_INFORMATION_REQUIRED', 'REJECTED'].includes(applicationStatus);
      return <>
        <TutorProfileForm value={value} onSaved={onSaved} />
        <TutorQualificationsEditor value={value} onSaved={onSaved} />
        <TutorDocumentForm onSaved={onSaved} />
        {canSubmit && <TutorApplicationSubmit onSaved={onSaved} />}
      </>;
    }
    if (module === 'profile') return <>
      <TutorProfileForm value={value} onSaved={onSaved} />
      <TutorQualificationsEditor value={value} onSaved={onSaved} />
      <TutorDocumentForm onSaved={onSaved} />
    </>;
    if (module === 'overview') return user.applicationStatus === 'APPROVED' ? null : <>
      <TutorQualificationsEditor value={value} onSaved={onSaved} />
      <TutorDocumentForm onSaved={onSaved} />
      <TutorApplicationSubmit onSaved={onSaved} />
    </>;
    if (module === 'assignments') return <TutorAssignmentActions value={value} onSaved={onSaved} />;
    if (module === 'progress') return <ProgressReportForm onSaved={onSaved} />;
    if (module === 'availability') return <AvailabilityEditor value={value} onSaved={onSaved} />;
    if (module === 'lessons') return <TutorLessonTools value={value} onSaved={onSaved} />;
    if (module === 'earnings') return <TutorEarningsPanel value={value} />;
    if (module === 'homework') return <HomeworkActions role="TUTOR" value={value} onSaved={onSaved} />;
    if (module === 'notifications') return <NotificationActions value={value} onSaved={onSaved} />;
    if (module === 'messages') return <MessagesPanel value={value} />;
    if (module === 'terms') return <CurrentTermsActions value={value} onSaved={onSaved} />;
    if (module === 'support') return <>
      <ApiForm title="Open a support ticket" endpoint="/support/tickets" fields={[
        { name: 'category', label: 'Category', type: 'select', required: true, options: [
          { value: 'PAYMENT_PROBLEM', label: 'Payment problem' }, { value: 'TUTOR_COMPLAINT', label: 'Tutor complaint' },
          { value: 'FAMILY_COMPLAINT', label: 'Family complaint' }, { value: 'SCHEDULE_ISSUE', label: 'Schedule issue' },
          { value: 'TECHNICAL_ISSUE', label: 'Technical issue' }, { value: 'OTHER', label: 'Other' },
        ] },
        { name: 'subject', label: 'Subject', required: true }, { name: 'description', label: 'Description', type: 'textarea', required: true },
      ]} onSaved={onSaved} />
      <SupportReplyActions value={value} onSaved={onSaved} />
    </>;
  }
  if (user.role === 'SYSTEM_ADMIN') {
    if (module === 'applications') return <ApplicationActions value={value} onSaved={onSaved} />;
    if (module === 'requests') return <AdminRequestActions value={value} onSaved={onSaved} />;
    if (module === 'subjects') return <>
      <ApiForm title="Add a subject" endpoint="/admin/subjects" fields={[
        { name: 'name', label: 'Subject name', required: true }, { name: 'category', label: 'Category' },
        { name: 'description', label: 'Description', type: 'textarea' },
      ]} onSaved={onSaved} />
      <AdminSubjectActions value={value} onSaved={onSaved} />
      <GradeLevelManager onSaved={onSaved} />
    </>;
    if (module === 'settings') return <SettingsEditor value={value} onSaved={onSaved} />;
    if (module === 'terms') return <AdminTermsActions value={value} onSaved={onSaved} />;
    if (module === 'support') return <>
      <SupportStatusActions value={value} onSaved={onSaved} />
      <SupportReplyActions value={value} onSaved={onSaved} />
    </>;
    if (module === 'payouts') return <AdminPayoutActions value={value} onSaved={onSaved} />;
    if (module === 'messages') return <MessagesPanel value={value} />;
  }
  return null;
}
