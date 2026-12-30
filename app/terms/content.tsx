"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useTranslation } from "@/lib/i18n";
import { LanguageSelector } from "@/components/omnidrop/language-selector";

/** Public page: it renders without Pi login (see components/app-wrapper.tsx). */
export default function TermsPage() {
  const { t, locale } = useTranslation();
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 bg-background px-4 py-8 text-foreground">
      <Link
        href="/"
        className="w-fit rounded-lg border border-[#154036]/30 px-3 py-2 text-sm font-semibold text-[#154036] hover:bg-[#E8F2EF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#154036]"
      >
        {t("legal.terms.text1")}
      </Link>

      <LanguageSelector />
      {locale !== "es" && <p role="note" className="text-sm text-muted-foreground">{t("legal.notice")}</p>}
      <header>
        <h1 className="text-2xl font-bold text-[#154036]">{t("legal.terms.text2")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("legal.terms.text3")}{" "}{t("legal.date")}
        </p>
        <p className="mt-2 text-sm font-semibold text-[#154036]">
          Independent application compatible with Pi Network
          <span className="block text-xs font-normal text-muted-foreground">
            {t("legal.terms.text4")}
          </span>
        </p>
      </header>

      <section className="rounded-2xl border border-[#D69E4E]/60 bg-[#FBF5EA] p-4 text-sm text-[#154036]">
        <p className="font-semibold">{t("legal.terms.text5")}</p>
        <p className="mt-1">
          {t("legal.terms.text6")}
        </p>
      </section>

      <LegalSection title={t("legal.terms.text7")}>
        <p>
          {t("legal.terms.text8")}{" "}
          <Link href="/privacy" className="font-semibold text-[#154036] underline underline-offset-4">
            {t("legal.terms.text9")}
          </Link>
          {t("legal.terms.text10")}
        </p>
      </LegalSection>

      <LegalSection title={t("legal.terms.text11")}>
        <p>
          {t("legal.terms.text12")}
        </p>
        <p>
          {t("legal.terms.text13")}
        </p>
        <p>
          {t("legal.terms.text14")}
        </p>
      </LegalSection>

      <LegalSection title={t("legal.terms.text15")}>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>{t("legal.terms.text16")}</strong>{" "}{t("legal.terms.text17")}
          </li>
          <li>
            <strong>{t("legal.terms.text18")}</strong>{" "}{t("legal.terms.text19")}{" "}{t("signup.duty.merchant")}
          </li>
          <li>
            <strong>{t("legal.terms.text20")}</strong>{" "}{t("legal.terms.text21")}{" "}{t("signup.duty.rider")}
          </li>
        </ul>
      </LegalSection>

      <LegalSection title={t("legal.terms.text22")}>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            {t("legal.terms.text23")}
          </li>
          <li>{t("legal.terms.text24")}</li>
          <li>
            {t("legal.terms.text25")}
          </li>
          <li>
            {t("legal.terms.text26")}
          </li>
        </ul>
      </LegalSection>

      <LegalSection title={t("legal.terms.text27")}>
        <p>
          {t("legal.terms.text28")}
        </p>
        <ol className="list-decimal space-y-2 pl-5">
          <li>
            {t("legal.terms.text29")}
          </li>
          <li>
            {t("legal.terms.text30")}
          </li>
          <li>
            {t("legal.terms.text31")}
          </li>
        </ol>
      </LegalSection>

      <LegalSection title={t("legal.terms.text32")}>
        <p>
          {t("legal.terms.text33")}
        </p>
      </LegalSection>

      <LegalSection title={t("legal.terms.text34")}>
        <p>
          {t("legal.terms.text35")}
        </p>
      </LegalSection>

      <LegalSection title={t("legal.terms.text36")}>
        <p>
          {t("legal.terms.text37")}
        </p>
      </LegalSection>

      <LegalSection title={t("legal.terms.text38")}>
        <p>
          {t("legal.terms.text39")}{" "}
          <a className="font-semibold underline underline-offset-4" href="mailto:soporte@omnidrop.app">
            soporte@omnidrop.app
          </a>{t("legal.terms.text40")}
        </p>
      </LegalSection>

      <footer className="flex flex-wrap gap-4 border-t border-border pt-4 text-sm">
        <Link href="/privacy" className="font-semibold text-[#154036] underline underline-offset-4">
          {t("legal.terms.text41")}
        </Link>
        <Link href="/" className="font-semibold text-[#154036] underline underline-offset-4">
          {t("legal.terms.text42")}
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
