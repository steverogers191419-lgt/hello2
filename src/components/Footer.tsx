import { useState } from 'react';
import { MapPin, X } from 'lucide-react';

type FooterTopic = 'about' | 'contact' | 'faq' | null;

const TOPIC_CONTENT: Record<Exclude<FooterTopic, null>, { title: string; body: string }> = {
  about: {
    title: 'About Lost & Found',
    body: 'Lost & Found is a privacy-preserving campus recovery platform. Finders publish only vague descriptions while protecting ownership with 2–3 private verification questions.',
  },
  contact: {
    title: 'Campus Helpdesk Contact',
    body: 'Student Affairs & Campus Security Desk · Main Quadrangle Building, Room 104 · lostandfound@campus.edu · Open Mon–Sat, 8:00 AM – 8:00 PM.',
  },
  faq: {
    title: 'Frequently Asked Questions',
    body: 'Why are item details vague? Keeping brand, shade, and sticker details hidden prevents false claims. Once your answers match all private questions, the finder’s contact is released immediately.',
  },
};

export function Footer() {
  const [activeTopic, setActiveTopic] = useState<FooterTopic>(null);

  return (
    <footer className="relative z-10 mx-auto mt-16 w-full max-w-6xl px-4 pb-10 sm:px-6">
      <div className="rounded-2xl border border-slate-200/80 bg-white/75 px-6 py-6 backdrop-blur-md transition-colors duration-300 dark:border-white/10 dark:bg-[#11172E]/75">
        {activeTopic && (
          <div className="mb-5 flex items-start justify-between gap-4 rounded-xl border border-slate-200/80 bg-slate-50/80 p-4 text-sm text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-white">
                {TOPIC_CONTENT[activeTopic].title}
              </h3>
              <p className="mt-1 leading-relaxed">{TOPIC_CONTENT[activeTopic].body}</p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTopic(null)}
              aria-label="Close footer info"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-[#4F7CFF] dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <MapPin className="h-4 w-4 text-[#4F7CFF] dark:text-[#5EEAD4]" aria-hidden="true" />
            <span>Lost &amp; Found</span>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-sm text-slate-600 dark:text-slate-300">
            <button
              type="button"
              onClick={() => setActiveTopic((t) => (t === 'about' ? null : 'about'))}
              className="font-medium transition-colors hover:text-[#4F7CFF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F7CFF] dark:hover:text-[#5EEAD4]"
            >
              About
            </button>
            <button
              type="button"
              onClick={() => setActiveTopic((t) => (t === 'contact' ? null : 'contact'))}
              className="font-medium transition-colors hover:text-[#4F7CFF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F7CFF] dark:hover:text-[#5EEAD4]"
            >
              Contact
            </button>
            <button
              type="button"
              onClick={() => setActiveTopic((t) => (t === 'faq' ? null : 'faq'))}
              className="font-medium transition-colors hover:text-[#4F7CFF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F7CFF] dark:hover:text-[#5EEAD4]"
            >
              FAQ
            </button>
          </div>

          <p className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
            &copy; 2026 Lost &amp; Found
          </p>
        </div>
      </div>
    </footer>
  );
}
