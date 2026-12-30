"use client";

import { Fragment, useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { formatLocale } from "@/lib/i18n/languages";
import { persistPreference } from "@/lib/i18n/resolve";
import { isNativeApp, nativeRole, piBrowserLink } from "@/lib/omnidrop/native-app";
import { STORE_LIMITS, STORE_TYPES, type OwnStoreStatus, type StoreType } from "@/lib/omnidrop/own-stores";
import { EMAIL_PATTERN, PHONE_PATTERN, type signupContact } from "@/lib/omnidrop/signup";
import { cn } from "@/lib/utils";
import { GOLD_BUTTON } from "./evaluator-guide";

/** What the sign-ups of a store and of a rider share: the pilot's, the one of Mainnet and the demo's. */
type Module = "merchant" | "rider";

export const SIGNUP_INPUT = "w-full min-w-0 rounded-lg border border-border bg-background px-3 py-2.5";
export const SIGNUP_LABEL = "flex flex-col gap-1.5 text-sm font-medium";
/** The card is narrower than the entry screen, whose gold button this is. */
const GO = cn(GOLD_BUTTON, "text-base leading-tight [overflow-wrap:anywhere]");

/** How a sign-up or an own store goes: the same for its owner and for the team. */
export function ReviewBadge({ status, className }: { status: OwnStoreStatus; className?: string }) {
  const { t } = useTranslation();
  const tone =
    status === "approved"
      ? "bg-pi-violet-100 text-pi-violet-700"
      : status === "pending" || status === "draft"
        ? "bg-pi-gold-100 text-pi-gold-700"
        : "bg-destructive/10 text-destructive";
  return (
    <span className={cn("inline-flex max-w-full shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold", tone, className)}>
      {t(status === "revoked" ? "operators.revoked" : `admin.promoStatus.${status}`)}
    </span>
  );
}

/** What a store is. Without `value` the form keeps it, and it starts with nothing chosen. */
export function StoreTypeSelect({ value, onChange }: { value?: StoreType; onChange?: (type: StoreType) => void }) {
  const { t } = useTranslation();
  return (
    <label className={SIGNUP_LABEL}>{t("signup.category")}
      <select
        name="category"
        required
        {...(onChange
          ? { value, onChange: (event) => onChange(event.target.value as StoreType) }
          : { defaultValue: "" })}
        className={cn(SIGNUP_INPUT, "min-h-11")}
      >
        {!onChange && <option value="" disabled>{t("operators.choose")}</option>}
        {STORE_TYPES.map((type) => <option key={type} value={type}>{t(`storeTypes.${type}`)}</option>)}
      </select>
    </label>
  );
}

/** Who it is and how to reach them. `owner`: a merchant, who signs up a store of its own. */
export function SignupFields({ module, owner = module === "merchant" }: { module: Module; owner?: boolean }) {
  const { t } = useTranslation();
  const field = (label: string, props: ComponentProps<"input">) => (
    <label className={SIGNUP_LABEL}>{label}
      <input className={SIGNUP_INPUT} required {...props} />
    </label>
  );
  return (
    <>
      {field(t(owner ? "signup.ownerName" : "signup.fullName"), { name: "name", minLength: 2, maxLength: 100, autoComplete: "name" })}
      {owner ? (
        <Fragment key="own">
          {field(t("signup.storeName"), { name: "detail", minLength: 2, maxLength: STORE_LIMITS.name })}
          <StoreTypeSelect />
          {field(t("signup.address"), { name: "address", minLength: 4, maxLength: STORE_LIMITS.address, autoComplete: "street-address" })}
        </Fragment>
      ) : field(t(module === "merchant" ? "operators.storeAndAddress" : "signup.vehicle"), { name: "detail", minLength: 2, maxLength: 160 })}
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
      <span className="min-w-0 [overflow-wrap:anywhere]">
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
export function SignupConsent({ owner }: { owner: boolean }) {
  const { t } = useTranslation();
  return (
    <Accept name="consent" path="/privacy" link={t("legal.privacy.text2")}>
      {t("mainnet.consent")}{owner && ` ${t("ownStore.published")}`}
    </Accept>
  );
}

/** The form as /api/operator-access and /api/applications read it. */
export const signupBody = (form: FormData) => ({
  ...Object.fromEntries(form), terms: form.has("terms"), consent: form.has("consent"),
});

/**
 * Sent: thanks, what comes next and, meanwhile, that panel with sample data. The demo gives
 * its own way in (`onEnter`); a real sign-up opens the demo by its address, and whoever has a
 * store of its own goes to set it up (`onStore`). The customer app has no panels: above this
 * card it offers the app of that one.
 */
export function SignupWelcome({ module, text, onEnter, onStore }: {
  module: Module; text: string; onEnter?: () => void; onStore?: () => void;
}) {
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
        <>
          {onStore && (
            <button type="button" onClick={onStore} className={GO}>
              {t("ownStore.open")}
              <ChevronRight className="size-5 shrink-0 rtl:-scale-x-100" aria-hidden="true" />
            </button>
          )}
          {/* The demo keeps this language, so it is not asked again inside. */}
          <a href={`/${module}?demo=${module}`} onClick={() => persistPreference(undefined, locale)}
            className={onStore ? "relative flex min-h-11 items-center font-semibold underline underline-offset-4" : GO}>
            {t("signup.explore")}
            {!onStore && <ChevronRight className="size-5 shrink-0 rtl:-scale-x-100" aria-hidden="true" />}
          </a>
        </>
      )}
    </div>
  );
}

/**
 * What the team reads of a sign-up, as rows of a <dl>. The older ones have no email, city nor
 * acceptance. `detail` is empty for an own store, which has its own card (store-review.tsx).
 */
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
