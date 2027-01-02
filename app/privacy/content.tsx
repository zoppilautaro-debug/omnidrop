"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useTranslation } from "@/lib/i18n";
import { LanguageSelector } from "@/components/omnidrop/language-selector";

/** Public page: it renders without Pi login (see components/app-wrapper.tsx). */
export default function PrivacyPage() {
  const { t, locale } = useTranslation();
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 bg-background px-4 py-8 text-foreground">
      <Link
        href="/"
        className="w-fit rounded-lg border border-[#154036]/30 px-3 py-2 text-sm font-semibold text-[#154036] hover:bg-[#E8F2EF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#154036]"
      >
        {t("legal.privacy.text1")}
      </Link>

      <LanguageSelector />
      {locale !== "es" && <p role="note" className="text-sm text-muted-foreground">{t("legal.notice")}</p>}
      <header>
        <h1 className="text-2xl font-bold text-[#154036]">{t("legal.privacy.text2")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("legal.privacy.text3")}{" "}{t("legal.date")}
        </p>
        <p className="mt-2 text-sm font-semibold text-[#154036]">
          Independent application compatible with Pi Network
          <span className="block text-xs font-normal text-muted-foreground">
            {t("legal.privacy.text4")}
          </span>
        </p>
      </header>

      <section className="rounded-2xl border border-[#D69E4E]/60 bg-[#FBF5EA] p-4 text-sm text-[#154036]">
        <p className="font-semibold">{t("legal.privacy.text5")}</p>
        <p className="mt-1">
          {t("legal.privacy.text6")}
        </p>
      </section>

      <LegalSection title={t("legal.privacy.text7")}>
        <p>
          {t("legal.privacy.text8")}
        </p>
        <p>
          {t("legal.privacy.text9")}
        </p>
      </LegalSection>

      <LegalSection title={t("legal.privacy.text10")}>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>{t("legal.privacy.text11")}</strong>{" "}{t("legal.privacy.text12")}
          </li>
          <li>
            <strong>{t("legal.privacy.text13")}</strong>{" "}{t("legal.privacy.text14")}
          </li>
          <li>
            <strong>{t("legal.privacy.text15")}</strong>{" "}{t("legal.privacy.text16")}
          </li>
          <li>
            <strong>{t("legal.privacy.text17")}</strong>{" "}{t("legal.privacy.text18")}
          </li>
          <li>
            <strong>{t("legal.privacy.text19")}</strong>{" "}{t("legal.privacy.text20")}
          </li>
          <li>
            <strong>{t("legal.privacy.text21")}</strong>{" "}{t("legal.privacy.text22")}
          </li>
          <li>
            <strong>{t("report.issue")}:</strong>{" "}{t("report.sends")}
          </li>
          <li>
            <strong>{t("ui.previewAccessScreen.signUp")}:</strong>{" "}
            {[t("signup.fullName"), t("signup.email"), t("signup.contact"), t("signup.city")].join(" · ")}. {t("mainnet.consent")} {t("ownStore.published")}
          </li>
        </ul>
      </LegalSection>

      <LegalSection title={t("legal.privacy.text23")}>
        <ul className="list-disc space-y-1 pl-5">
          <li>{t("legal.privacy.text24")}</li>
          <li>{t("legal.privacy.text25")}</li>
          <li>{t("legal.privacy.text26")}</li>
          <li>{t("legal.privacy.text27")}</li>
        </ul>
        <p>{t("legal.privacy.text28")}</p>
      </LegalSection>

      <LegalSection title={t("legal.privacy.text29")}>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>{t("legal.privacy.text30")}</strong>{" "}{t("legal.privacy.text31")}
          </li>
          <li>
            <strong>{t("legal.privacy.text32")}</strong>{" "}{t("legal.privacy.text33")}
          </li>
          <li>
            <strong>{t("legal.privacy.text34")}</strong>{" "}{t("legal.privacy.text35")}
          </li>
          <li>
            <strong>{t("legal.privacy.text36")}</strong>{" "}{t("legal.privacy.text37")}
          </li>
        </ul>
      </LegalSection>

      <LegalSection title={t("legal.privacy.text38")}>
        <p>
          <strong>
            {t("legal.privacy.text39")}
          </strong>{" "}
          {t("legal.privacy.text40")}
        </p>
        <p>
          {t("legal.privacy.text41")}{" "}
          <Link href="/terms" className="underline">{t("legal.privacy.text42")}</Link>.
        </p>
        <p>
          {t("legal.privacy.text43")}
        </p>
      </LegalSection>

      <LegalSection title={t("legal.privacy.text44")}>
        <p>
          {t("legal.privacy.text45")}
        </p>
      </LegalSection>

      <LegalSection title={t("legal.privacy.text46")}>
        <p>
          {t("legal.privacy.text47")}
        </p>
        <p>
          {t("legal.privacy.text48")}{" "}
          <a className="font-semibold underline underline-offset-4" href="mailto:soporte@omnidrop.app">
            soporte@omnidrop.app
          </a>{t("legal.privacy.text49")}
        </p>
      </LegalSection>

      <LegalSection title={t("legal.privacy.text50")}>
        <p>
          {t("legal.privacy.text51")}
        </p>
      </LegalSection>

      <footer className="flex flex-wrap gap-4 border-t border-border pt-4 text-sm">
        <Link href="/terms" className="font-semibold text-[#154036] underline underline-offset-4">
          {t("legal.privacy.text52")}
        </Link>
        <Link href="/" className="font-semibold text-[#154036] underline underline-offset-4">
          {t("legal.privacy.text53")}
        </Link>
      </footer>
    </main>
  );
}

function LegalSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2 text-sm leading-relaxed">
      <h2 className="text-base font-bold text-foreground">{title}</h2>
      {children}
    </section>
  );
}
