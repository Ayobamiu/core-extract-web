"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  submitDemoLead,
  submitDemoVolume,
  trackDemoEvent,
  type DemoVolume,
} from "@/lib/demoApi";
import { INVALID_EMAIL_ERROR, isValidEmail } from "@/lib/companyEmail";

const VOLUMES: Array<[DemoVolume, string]> = [
  ["few", "A few"],
  ["hundreds", "Hundreds"],
  ["thousands", "Thousands+"],
];

type Step = "volume" | "batch" | "correction" | "thanks" | "none";

/**
 * Lead capture v2 (2026-12-16). Visitors pull these files from state well
 * record systems in bulk, so one free file is the wrong offer. In order:
 *  1. "How many of these do you have?" — one click, no email, asked while
 *     the file runs (usually under a minute) so even a visitor who leaves
 *     tells us something.
 *  2. Hundreds or thousands → "We'll run your next 50 free" (email).
 *  3. On a result → "Anything wrong? We'll send the corrected file" (note + email).
 */
export default function DemoLeadBar({
  sessionId,
  token,
  stage,
  volume: savedVolume,
  batchRequested,
  correctionRequested,
  showCorrection,
  defaultEmail,
  onChange,
}: {
  sessionId: string;
  token: string;
  stage: "processing" | "result";
  volume: DemoVolume | null;
  batchRequested: boolean;
  correctionRequested: boolean;
  /** Off when another offer (the hand-run review) already asks for an email. */
  showCorrection: boolean;
  defaultEmail?: string | null;
  onChange?: () => void;
}) {
  const [volume, setVolume] = useState<DemoVolume | null>(savedVolume);
  const [batchSentTo, setBatchSentTo] = useState<string | null>(null);
  const [correctionSentTo, setCorrectionSentTo] = useState<string | null>(null);
  const [correctionOpen, setCorrectionOpen] = useState(false);
  const [email, setEmail] = useState(defaultEmail || "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = useRef(new Set<string>());

  useEffect(() => {
    if (savedVolume) setVolume(savedVolume);
  }, [savedVolume]);
  useEffect(() => {
    if (!email && defaultEmail) setEmail(defaultEmail);
  }, [defaultEmail, email]);

  const batchDone = batchRequested || Boolean(batchSentTo);
  // The processing view and the result view mount separate bars, so the
  // server flag (not local state) carries the batch confirmation across.
  const batchEmail = batchSentTo || (batchRequested ? defaultEmail || null : null);
  const correctionDone = correctionRequested || Boolean(correctionSentTo);

  let step: Step;
  if (!volume) step = "volume";
  else if (volume !== "few" && !batchDone) step = "batch";
  else if (stage === "result" && showCorrection && !correctionDone)
    step = "correction";
  else if (batchEmail || correctionSentTo || stage === "processing")
    step = "thanks";
  else step = "none";

  useEffect(() => {
    const event =
      step === "volume"
        ? "volume_prompt_shown"
        : step === "batch"
          ? "batch_offer_shown"
          : null;
    if (!event || shown.current.has(event)) return;
    shown.current.add(event);
    trackDemoEvent(event, { sessionId, token, detail: { stage } });
  }, [step, stage, sessionId, token]);

  async function chooseVolume(v: DemoVolume) {
    setVolume(v);
    setError(null);
    try {
      await submitDemoVolume(sessionId, token, v);
      onChange?.();
    } catch {
      /* the answer is a hint; never block the page on it */
    }
  }

  async function sendLead(intent: "batch" | "correction", e: React.FormEvent) {
    e.preventDefault();
    const value = email.trim();
    if (!isValidEmail(value)) {
      setError(INVALID_EMAIL_ERROR);
      return;
    }
    if (intent === "correction" && !note.trim()) {
      setError("Tell us what looks wrong.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await submitDemoLead(
        sessionId,
        token,
        value,
        intent,
        undefined,
        intent === "correction" ? note.trim() : undefined,
      );
      if (intent === "batch") setBatchSentTo(result.email);
      else setCorrectionSentTo(result.email);
      onChange?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not send. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (step === "none") return null;

  const shell =
    "rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2.5 text-sm text-neutral-900";

  if (step === "volume") {
    return (
      <div
        className={`${shell} flex flex-col gap-2 sm:flex-row sm:items-center`}
      >
        <p className="min-w-0 flex-1 font-medium">
          {stage === "processing"
            ? "While this runs: how many of these do you have?"
            : "How many of these do you have?"}
        </p>
        <div
          className="flex shrink-0 gap-1.5"
          role="group"
          aria-label="How many of these do you have?"
        >
          {VOLUMES.map(([v, label]) => (
            <button
              key={v}
              type="button"
              onClick={() => void chooseVolume(v)}
              className="rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-[13px] font-medium hover:border-neutral-900"
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (step === "batch") {
    return (
      <form onSubmit={(e) => void sendLead("batch", e)} className={shell}>
        <p className="font-medium">
          {volume === "thousands"
            ? "Thousands of these?"
            : "Hundreds of these?"}{" "}
          We&apos;ll run your next 50 free.
        </p>
        <p className="mt-0.5 text-neutral-600">
          Leave your email and we&apos;ll reply within one business day to set
          up the transfer.
        </p>
        <EmailRow
          email={email}
          setEmail={(v) => {
            setEmail(v);
            setError(null);
          }}
          busy={busy}
          label="Send"
          aria="Email for the free batch"
        />
        {error && <p className="mt-1.5 text-red-700">{error}</p>}
      </form>
    );
  }

  // Results usually land within a minute, often right after the visitor
  // accepts the batch offer; keep that confirmation on screen.
  const batchNote = batchEmail ? (
    <p className="mb-2 text-neutral-600" role="status">
      Got it. We&apos;ll email{" "}
      <span className="font-medium text-neutral-900">{batchEmail}</span> within
      one business day to collect your next 50.
    </p>
  ) : null;

  if (step === "correction") {
    if (!correctionOpen) {
      return (
        <div className={shell}>
          {batchNote}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <p className="min-w-0 flex-1">
              <span className="font-medium">Spot something wrong?</span>{" "}
              <span className="text-neutral-600">
                Tell us, and we&apos;ll send you the corrected file.
              </span>
            </p>
            <button
              type="button"
              onClick={() => {
                setCorrectionOpen(true);
                trackDemoEvent("correction_opened", { sessionId, token });
              }}
              className="shrink-0 rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-[13px] font-medium hover:border-neutral-900"
            >
              Report a mistake
            </button>
          </div>
        </div>
      );
    }
    return (
      <form onSubmit={(e) => void sendLead("correction", e)} className={shell}>
        {batchNote}
        <p className="font-medium">What looks wrong?</p>
        <textarea
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            setError(null);
          }}
          rows={2}
          maxLength={2000}
          autoFocus
          placeholder="e.g. The porcelanite at 700 ft should start at 750 ft"
          aria-label="What looks wrong"
          className="mt-1.5 w-full rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-neutral-900"
        />
        <EmailRow
          email={email}
          setEmail={(v) => {
            setEmail(v);
            setError(null);
          }}
          busy={busy}
          label="Send the fix"
          aria="Email for the corrected file"
        />
        {error && <p className="mt-1.5 text-red-700">{error}</p>}
      </form>
    );
  }

  // thanks
  return (
    <div className={shell} role="status">
      {batchEmail && correctionSentTo ? (
        <>
          Thanks. We&apos;ll email{" "}
          <span className="font-medium">{correctionSentTo}</span> within one
          business day with the corrected file and to collect your next 50.
        </>
      ) : batchEmail ? (
        <>
          Got it. We&apos;ll email{" "}
          <span className="font-medium">{batchEmail}</span> within one business
          day to collect your next 50.
        </>
      ) : correctionSentTo ? (
        <>
          Thanks. We&apos;ll fix it and send the corrected file to{" "}
          <span className="font-medium">{correctionSentTo}</span> within one
          business day.
        </>
      ) : (
        <>Thanks. Your results will appear here in a few minutes.</>
      )}
    </div>
  );
}

function EmailRow({
  email,
  setEmail,
  busy,
  label,
  aria,
}: {
  email: string;
  setEmail: (v: string) => void;
  busy: boolean;
  label: string;
  aria: string;
}) {
  return (
    <div className="mt-2 flex flex-col gap-2 sm:flex-row">
      <input
        type="email"
        autoComplete="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="you@company.com"
        aria-label={aria}
        className="min-w-0 flex-1 rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-neutral-900"
      />
      <button
        type="submit"
        disabled={busy}
        className="shrink-0 rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-60"
      >
        {busy ? "Sending…" : label}
      </button>
    </div>
  );
}
