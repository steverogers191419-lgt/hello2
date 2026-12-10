import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Lock,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { ItemCard } from '../components/ItemCard';
import { CAMPUS_PLACES, CATEGORIES } from '../data/categories';
import { checkDuplicateReport, createItem } from '../services/api';
import type { CampusPlace, CategorySlug, FoundItem } from '../types';

interface QuestionPair {
  question: string;
  answer: string;
}

function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function ReportFound() {
  const todayISO = getTodayISO();

  const [title, setTitle] = useState('');
  const [categorySlug, setCategorySlug] = useState<CategorySlug>('electronics');
  const [place, setPlace] = useState<CampusPlace>('Library');
  const [dateISO, setDateISO] = useState(todayISO);
  const [vagueDescription, setVagueDescription] = useState('');
  const [questions, setQuestions] = useState<QuestionPair[]>([
    { question: '', answer: '' },
    { question: '', answer: '' },
  ]);
  const [photos, setPhotos] = useState<File[]>([]);

  const [errors, setErrors] = useState<string[]>([]);
  const [duplicateWarning, setDuplicateWarning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [createdItem, setCreatedItem] = useState<FoundItem | null>(null);

  const containsDigits = /\d/.test(vagueDescription);

  const addQuestion = () => {
    if (questions.length >= 5) return;
    setQuestions((prev) => [...prev, { question: '', answer: '' }]);
  };

  const removeQuestion = (index: number) => {
    if (questions.length <= 2) return;
    setQuestions((prev) => prev.filter((_, idx) => idx !== index));
  };

  const updateQuestion = (index: number, field: keyof QuestionPair, value: string) => {
    setQuestions((prev) =>
      prev.map((pair, idx) => (idx === index ? { ...pair, [field]: value } : pair))
    );
  };

  const validateForm = (): string[] => {
    const errs: string[] = [];
    const cleanTitle = title.trim();
    const cleanDesc = vagueDescription.trim();

    if (!cleanTitle) {
      errs.push('Item title is required.');
    } else if (cleanTitle.length < 3 || cleanTitle.length > 60) {
      errs.push('Item title must be between 3 and 60 characters.');
    }

    if (!dateISO) {
      errs.push('Date found is required.');
    } else if (dateISO > todayISO) {
      errs.push('Date found cannot be in the future.');
    }

    if (cleanDesc.length < 10 || cleanDesc.length > 200) {
      errs.push('Vague public description must be between 10 and 200 characters.');
    }

    if (questions.length < 2 || questions.length > 5) {
      errs.push('You must provide between 2 and 5 private verification questions.');
    }

    const seenQuestions = new Set<string>();
    questions.forEach((pair, idx) => {
      const q = pair.question.trim();
      const a = pair.answer.trim();
      if (!q || q.length > 100) {
        errs.push(`Question ${idx + 1} is required (max 100 characters).`);
      } else {
        const qKey = q.toLowerCase();
        if (seenQuestions.has(qKey)) {
          errs.push('Private questions must not be identical.');
        }
        seenQuestions.add(qKey);
      }
      if (!a || a.length > 100) {
        errs.push(`Answer ${idx + 1} is required (max 100 characters).`);
      }
    });

    if (photos.length !== 1) {
      errs.push('Upload one photo of the item.');
    } else if (photos.some((photo) => !['image/jpeg', 'image/png', 'image/webp'].includes(photo.type))) {
      errs.push('Photos must be JPEG, PNG, or WebP images.');
    }

    return errs;
  };

  const submitReport = async (bypassDuplicateCheck: boolean) => {
    const validationErrors = validateForm();
    if (validationErrors.length > 0) {
      setErrors(validationErrors);
      return;
    }

    setErrors([]);
    setSubmitting(true);

    try {
      if (!bypassDuplicateCheck) {
        const isDuplicate = await checkDuplicateReport(title, place, dateISO);
        if (isDuplicate) {
          setDuplicateWarning(true);
          setSubmitting(false);
          return;
        }
      }

      const item = await createItem({
        title,
        categorySlug,
        place,
        dateISO,
        vagueDescription,
        questions,
        photos,
      });

      setDuplicateWarning(false);
      setCreatedItem(item);
    } catch (submitError) {
      setErrors([submitError instanceof Error ? submitError.message : 'Failed to submit report.']);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    void submitReport(false);
  };

  if (createdItem) {
    return (
      <div className="animate-page-enter relative z-10 mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <div className="rounded-2xl border border-[#2ECC71]/35 bg-white/85 p-6 shadow-sm backdrop-blur-md dark:bg-[#131934]/85 sm:p-8">
          <div className="flex items-center gap-3 text-[#15803D] dark:text-[#2ECC71]">
            <CheckCircle2 className="h-7 w-7 animate-pop-check" aria-hidden="true" />
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
              Found Item Published
            </h1>
          </div>

          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            Your vague public listing is now live. Private questions and normalised answers are
            protected and never displayed publicly.
          </p>

          <div className="mt-6">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Public Preview Card
            </p>
            <ItemCard item={createdItem} />
          </div>

          <div className="mt-7 flex flex-wrap gap-3">
            <Link
              to="/finder-dashboard"
              className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#4F7CFF] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#3F6DF5]"
            >
              Go to Finder Dashboard
            </Link>
            <button
              type="button"
              onClick={() => {
                setCreatedItem(null);
                setTitle('');
                setVagueDescription('');
                setPhotos([]);
                setQuestions([
                  { question: '', answer: '' },
                  { question: '', answer: '' },
                ]);
              }}
              className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-slate-300 px-6 py-2.5 text-sm font-semibold text-slate-800 hover:border-[#4F7CFF] dark:border-white/20 dark:text-white"
            >
              Report Another Item
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="animate-page-enter relative z-10 mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-4xl">
          Report a Found Item
        </h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          Share a vague public description, upload one item photo, and add 2 to 5 private
          verification questions.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        noValidate
        className="space-y-8 rounded-2xl border border-slate-200/80 bg-white/85 p-6 shadow-sm backdrop-blur-md dark:border-white/10 dark:bg-[#131934]/85 sm:p-8"
      >
        {errors.length > 0 && (
          <div
            role="alert"
            aria-live="polite"
            className="rounded-xl border border-[#FF6B6B]/45 bg-[#FF6B6B]/10 p-4 text-sm text-[#B91C1C] dark:text-[#FCA5A5]"
          >
            <p className="font-semibold">Please fix the following before publishing:</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-5">
              {errors.map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
            {errors.some((err) => err.includes('Authentication required')) && (
              <Link
                to="/login"
                className="mt-3 inline-flex min-h-[40px] items-center rounded-full bg-[#4F7CFF] px-4 py-2 text-xs font-semibold text-white"
              >
                Sign in to publish this report
              </Link>
            )}
          </div>
        )}

        {duplicateWarning && (
          <div
            role="alert"
            aria-live="polite"
            className="rounded-xl border border-amber-500/45 bg-amber-500/12 p-4 text-sm text-amber-900 dark:text-amber-200"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">Possible duplicate report detected</p>
                <p className="mt-1">
                  An item with the same title, place, and date already exists. Please double-check
                  before posting twice.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void submitReport(true)}
                    className="rounded-full bg-amber-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
                  >
                    Submit anyway
                  </button>
                  <button
                    type="button"
                    onClick={() => setDuplicateWarning(false)}
                    className="rounded-full border border-amber-600/40 px-4 py-1.5 text-xs font-semibold"
                  >
                    Review details
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Public details */}
        <section className="space-y-4">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            1. Public Listing Details
          </h2>

          <div>
            <label
              htmlFor="report-title"
              className="block text-sm font-medium text-slate-800 dark:text-slate-200"
            >
              Item title <span className="text-[#FF6B6B]">*</span>
            </label>
            <input
              id="report-title"
              type="text"
              maxLength={60}
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Folded card wallet"
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300/80 bg-white/90 px-3.5 py-2 text-sm text-slate-900 focus:border-[#4F7CFF] focus:outline-none dark:border-white/15 dark:bg-[#0B1020]/70 dark:text-white dark:focus:border-[#5EEAD4]"
            />
            <p className="mt-1 text-right text-xs text-slate-500 tabular-nums dark:text-slate-400">
              {title.trim().length} / 60
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="report-category"
                className="block text-sm font-medium text-slate-800 dark:text-slate-200"
              >
                Category <span className="text-[#FF6B6B]">*</span>
              </label>
              <select
                id="report-category"
                value={categorySlug}
                onChange={(e) => setCategorySlug(e.target.value as CategorySlug)}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300/80 bg-white/90 px-3 py-2 text-sm text-slate-900 focus:border-[#4F7CFF] focus:outline-none dark:border-white/15 dark:bg-[#0B1020]/70 dark:text-white"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="report-place"
                className="block text-sm font-medium text-slate-800 dark:text-slate-200"
              >
                Place found <span className="text-[#FF6B6B]">*</span>
              </label>
              <select
                id="report-place"
                value={place}
                onChange={(e) => setPlace(e.target.value as CampusPlace)}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300/80 bg-white/90 px-3 py-2 text-sm text-slate-900 focus:border-[#4F7CFF] focus:outline-none dark:border-white/15 dark:bg-[#0B1020]/70 dark:text-white"
              >
                {CAMPUS_PLACES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="report-date"
                className="block text-sm font-medium text-slate-800 dark:text-slate-200"
              >
                Date found <span className="text-[#FF6B6B]">*</span>
              </label>
              <input
                id="report-date"
                type="date"
                max={todayISO}
                required
                value={dateISO}
                onChange={(e) => setDateISO(e.target.value)}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300/80 bg-white/90 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-[#4F7CFF] focus:outline-none dark:border-white/15 dark:bg-[#0B1020]/70 dark:text-white"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label
                htmlFor="report-vague-desc"
                className="block text-sm font-medium text-slate-800 dark:text-slate-200"
              >
                Vague public description <span className="text-[#FF6B6B]">*</span>
              </label>
              <span className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                {vagueDescription.trim().length} / 200
              </span>
            </div>
            <textarea
              id="report-vague-desc"
              rows={3}
              maxLength={200}
              required
              value={vagueDescription}
              onChange={(e) => setVagueDescription(e.target.value)}
              placeholder="e.g. Found a compact pocket wallet near the canteen benches after lunch."
              className="mt-1.5 w-full rounded-xl border border-slate-300/80 bg-white/90 px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#4F7CFF] focus:outline-none dark:border-white/15 dark:bg-[#0B1020]/70 dark:text-white dark:focus:border-[#5EEAD4]"
            />
            <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
              Keep it vague. Do not include brand, colour shades, serial numbers or anything only
              the owner would know.
            </p>
            {containsDigits && (
              <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Heads up: your description includes numbers. Make sure you are not exposing a
                  room, ID, or serial number.
                </span>
              </p>
            )}
          </div>
        </section>

        {/* Private Questions */}
        <section className="space-y-4 border-t border-slate-200/80 pt-6 dark:border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-white">
                <Lock className="h-4 w-4 text-[#4F7CFF] dark:text-[#5EEAD4]" aria-hidden="true" />
                <span>2. Private Verification Questions (2 to 5)</span>
              </h2>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                Answers are never displayed. They are normalised (lowercase, trimmed) and stored
                only as a salted hash.
              </p>
            </div>

            {questions.length < 5 && (
              <button
                type="button"
                onClick={addQuestion}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#4F7CFF]/45 bg-[#4F7CFF]/10 px-4 py-1.5 text-xs font-semibold text-[#335CE8] hover:bg-[#4F7CFF]/20 dark:border-[#5EEAD4]/40 dark:bg-[#5EEAD4]/10 dark:text-[#5EEAD4]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add question</span>
              </button>
            )}
          </div>

          <div className="space-y-4">
            {questions.map((pair, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-4 dark:border-white/10 dark:bg-white/5"
              >
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    Question {idx + 1}
                  </span>
                  {questions.length > 2 && (
                    <button
                      type="button"
                      onClick={() => removeQuestion(idx)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#B91C1C] hover:underline dark:text-[#FF8E8E]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor={`q-text-${idx}`}
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Question prompt <span className="text-[#FF6B6B]">*</span>
                    </label>
                    <input
                      id={`q-text-${idx}`}
                      type="text"
                      maxLength={100}
                      required
                      value={pair.question}
                      onChange={(e) => updateQuestion(idx, 'question', e.target.value)}
                      placeholder="e.g. What sticker is inside the case?"
                      className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300/80 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#4F7CFF] focus:outline-none dark:border-white/15 dark:bg-[#0B1020]/70 dark:text-white"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`q-answer-${idx}`}
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Expected answer <span className="text-[#FF6B6B]">*</span>
                    </label>
                    <input
                      id={`q-answer-${idx}`}
                      type="text"
                      maxLength={100}
                      required
                      value={pair.answer}
                      onChange={(e) => updateQuestion(idx, 'answer', e.target.value)}
                      placeholder="e.g. astronaut"
                      className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300/80 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#4F7CFF] focus:outline-none dark:border-white/15 dark:bg-[#0B1020]/70 dark:text-white"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Private photos */}
        <section className="space-y-4 border-t border-slate-200/80 pt-6 dark:border-white/10">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-white">
              <Upload className="h-4 w-4 text-[#2ECC71]" aria-hidden="true" />
              <span>3. Item Photo</span>
            </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Your photo is private, sanitized, and used to build additional ownership questions.
            </p>
          </div>
          <div>
            <label htmlFor="report-photos" className="block text-sm font-medium text-slate-800 dark:text-slate-200">
              Choose one photo <span className="text-[#FF6B6B]">*</span>
            </label>
            <input
              id="report-photos"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => setPhotos(event.target.files?.[0] ? [event.target.files[0]] : [])}
              className="mt-2 block w-full text-sm text-slate-700 file:mr-4 file:rounded-full file:border-0 file:bg-[#4F7CFF]/10 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-[#335CE8] dark:text-slate-300"
            />
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              {photos.length ? `${photos[0].name} selected.` : 'No photo selected.'} Use a JPEG, PNG, or WebP image (up to 16 MB).
            </p>
          </div>
        </section>

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-[46px] items-center justify-center rounded-full bg-[#4F7CFF] px-8 py-2.5 text-sm font-semibold text-white shadow-md shadow-[#4F7CFF]/25 transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#3F6DF5] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? 'Publishing...' : 'Publish Found Item'}
          </button>
        </div>
      </form>
    </div>
  );
}
