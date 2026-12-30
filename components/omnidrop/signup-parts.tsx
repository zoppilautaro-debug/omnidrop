"use client";

import { Fragment, useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { formatLocale } from "@/lib/i18n/languages";
import { persistPreference } from "@/lib/i18n/resolve";
import { isNativeApp, nativeRole, piBrowserLink } from "@/lib/omnidrop/native-app";
import { EMAIL_PATTERN, PHONE_PATTERN, type signupContact } from "@/lib/omnidrop/signup";
import { cn } from "@/lib/utils";
import { GOLD_BUTTON } from "./evaluator-guide";

/** What the sign-ups of a store and of a rider share: the pilot's, the one of Mainnet and the demo's. */
type Module = "merchant" | "rider";

export const SIGNUP_INPUT = "w-full min-w-0 rounded-lg border border-border bg-background px-3 py-2.5";
export const SIGNUP_LABEL = "flex flex-col gap-1.5 text-sm font-medium";
/** The card is narrower than the entry screen, whose gold button this is. */
const GO = cn(GOLD_BUTTON, "text-base leading-tight");

/** Who it is and how to reach them. */
export function SignupFields({ module }: { module: Module }) {
  const { t } = useTranslation();
  const field = (label: string, props: ComponentProps<"input">) => (
    <label className={SIGNUP_LABEL}>{label}
      <input className={SIGNUP_INPUT} required {...props} />
    </label>
  );
  return (
    <>
      {field(t("signup.fullName"), { name: "name", minLength: 2, maxLength: 100, autoComplete: "name" })}
      {field(module === "merchant" ? t("operators.storeAndAddress") : t("signup.vehicle"), { name: "detail", minLength: 2, maxLength: 160 })}
      {field(t("signup.email"), { name: "email", type: "email", dir: "ltr", maxLength: 120, pattern: EMAIL_PATTERN, autoComplete: "email" })}
      {field(t("signup.contact"), { name: "contact", type: "tel", dir: "ltr", maxLength: 40, pattern: PHONE_PATTERN, autoComplete: "tel", placeholder: "+54 9 223 …" })}
      {field(t("signup.city"), { name: "city", minLength: 2, maxLength: 80, autoComplete: "address-level2" })}
    </>
  );
}

/** A required box and the page it speaks of, which never takes the place of a half-filled form. */
function Accept({ name, path, link, children }: { name: string; path: string; link: string; children: ReactNode }) {
  const native = isNativeApp();
  return (
    <label className="flex items-start gap-2 text-xs">
      <input name={name} type="checkbox" required className="mt-0.5 size-5 shrink-0 accent-pi-violet-700" />
      <span>
        {children}{" "}
        <a href={native ? piBrowserLink(path) : path} target={native ? undefined : "_blank"} rel="noopener noreferrer" className="font-semibold underline">{link}</a>
      </span>
    </label>
  );
}

/** Each store and each rider answers for its own: required in every sign-up. */
export function SignupTerms({ module }: { module: Module }) {
  const { t } = useTranslation();
  return (
    <Accept name="terms" path="/terms" link={t("legal.terms.text2")}>
      <strong>{t("signup.terms")}</strong> {t(`signup.duty.${module}`)}
    </Accept>
  );
}

/** What these details are for. The demo has none: they stay in the browser. */
export function SignupConsent() {
  const { t } = useTranslation();
  return <Accept name="consent" path="/privacy" link={t("legal.privacy.text2")}>{t("mainnet.consent")}</Accept>;
}

/** The form as /api/operator-access and /api/applications read it. */
export const signupBody = (form: FormData) => ({
  ...Object.fromEntries(form), terms: form.has("terms"), consent: form.has("consent"),
});

/**
 * Sent: thanks, what comes next and, meanwhile, that panel with sample data. The demo gives
 * its own way in (`onEnter`); a real sign-up opens the demo by its address. The customer app
 * has no panels: above this card it offers the app of that one.
 */
export function SignupWelcome({ module, text, onEnter }: { module: Module; text: string; onEnter?: () => void }) {
  const { locale, t } = useTranslation();
  const card = useRef<HTMLDivElement>(null);
  // The button that sent it was at the end of a long form. In braces: new browsers return a promise here.
  useEffect(() => { card.current?.scrollIntoView({ block: "center" }); }, []);
  return (
    <div ref={card} role="status" className="relative flex flex-col items-center gap-3 overflow-hidden rounded-2xl border border-pi-gold-400/60 bg-linear-to-br from-pi-violet-900 via-pi-violet-900 to-pi-violet-700 p-5 text-center text-sm text-white shadow-lg">
      <span aria-hidden="true" className="pointer-events-none absolute -end-10 -top-10 size-32 rounded-full border border-pi-gold-400/45" />
      {/* eslint-disable-next-line @next/next/no-img-element -- local static logo */}
      <img src="/logo-omnidrop.png" alt="" width={64} height={64} className="relative size-16 rounded-full border border-pi-gold-400/60" />
      <h2 className="relative text-balance text-xl font-extrabold leading-tight text-pi-gold-400">{t("signup.thanks")}</h2>
      <p>{text}</p>
      {!onEnter && <p className="w-full rounded-xl border border-white/15 bg-white/10 p-3 font-medium">{t("signup.notYet")}</p>}
      {onEnter ? (
        <button type="button" onClick={onEnter} className={GO}>{t("signup.enterEvaluation")}</button>
      ) : nativeRole() !== "customer" && (
        // The demo keeps this language, so it is not asked again inside.
        <a href={`/${module}?demo=${module}`} onClick={() => persistPreference(undefined, locale)} className={GO}>
          {t("signup.explore")}
          <ChevronRight className="size-5 shrink-0 rtl:-scale-x-100" aria-hidden="true" />
        </a>
      )}
    </div>
  );
}

/** What the team reads of a sign-up, as rows of a <dl>. The older ones have no email, city nor acceptance. */
export function SignupRows({ module, detail, submittedAt, city, email, contact, termsAt, termsVersion }: {
  module: Module; detail: string; submittedAt: string | null;
} & Partial<ReturnType<typeof signupContact>>) {
  const { locale, t } = useTranslation();
  const date = (at: string) => new Date(at).toLocaleString(formatLocale(locale), { dateStyle: "short", timeStyle: "short" });
  const rows: [string, ReactNode][] = [
    [module === "merchant" ? t("operators.storeAndAddress") : city ? t("signup.vehicle") : t("operators.cityAndVehicle"), detail && <bdi>{detail}</bdi>],
    [t("signup.city"), city && <bdi>{city}</bdi>],
    [t("signup.email"), email && <a href={`mailto:${email}`} dir="ltr" className="font-semibold underline">{email}</a>],
    [t("signup.contact"), contact && <a href={`tel:${contact.replace(/[^\d+]/g, "")}`} dir="ltr" className="font-semibold underline">{contact}</a>],
    [t("operators.date"), submittedAt && date(submittedAt)],
    [t("legal.terms.text2"), termsAt && `${date(termsAt)} · ${termsVersion}`],
  ];
  return (
    <>
      {rows.map(([name, value]) => value && (
        <Fragment key={name}>
          <dt>{name}</dt>
          <dd className="min-w-0 [overflow-wrap:anywhere]">{value}</dd>
        </Fragment>
      ))}
    </>
  );
}
