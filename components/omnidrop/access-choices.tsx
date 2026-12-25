"use client";

import { Download, LogIn, UserPlus } from "lucide-react";
import { useOmniNavigation } from "@/contexts/omnidrop-navigation-context";
import { useTranslation } from "@/lib/i18n";
import { ANDROID_APPS } from "@/lib/omnidrop/android-apps";
import { isNativeApp } from "@/lib/omnidrop/native-app";
import { LinkWithCopy } from "./mainnet-notice";

/** Each choice is a screen of the access: Back returns to the choices. */
const SCREENS = ["login", "register", "app"] as const;

export function useAccessScreen() {
  const { screens } = useOmniNavigation();
  return SCREENS.find((screen) => screens.includes(screen)) ?? null;
}

/** First screen of Merchant and Rider (Mainnet and the pilot): enter, sign up or get the Android app. */
export function AccessChoices({ module }: { module: "merchant" | "rider" }) {
  const { open } = useOmniNavigation();
  const { t } = useTranslation();
  const choices = [
    { screen: "login", Icon: LogIn, title: t("ui.previewAccessScreen.logIn"), detail: t("previewAccess.haveAccount") },
    { screen: "register", Icon: UserPlus, title: t("ui.previewAccessScreen.signUp"), detail: t(`nav.${module}`) },
    { screen: "app", Icon: Download, title: t("rider.apk.download"), detail: `${ANDROID_APPS[module].name} · Android` },
  ];
  return (
    <div className="flex flex-col gap-3">
      {/* Inside an Android app there is nothing to download. */}
      {choices.filter(({ screen }) => screen !== "app" || !isNativeApp()).map(({ screen, Icon, title, detail }) => (
        <button
          key={screen}
          type="button"
          onClick={() => open(screen)}
          className={`flex min-h-16 w-full items-center gap-3 rounded-xl border px-4 py-3 text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pi-violet-700 ${
            screen === "login" ? "border-transparent bg-pi-violet-700 text-white" : "border-border bg-background hover:bg-secondary"
          }`}
        >
          <Icon className="size-5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 [overflow-wrap:anywhere]">
            <span className="block font-semibold">{title}</span>
            <span className="block text-xs opacity-80">{detail}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

/** The app of this module. It works with the Testnet pilot, also when it is offered in Mainnet. */
export function AccessApp({ module }: { module: "merchant" | "rider" }) {
  const { t } = useTranslation();
  const { name, version, url, sha256 } = ANDROID_APPS[module];
  return (
    <div className="text-sm">
      <p className="font-semibold">{`${name} · Android v${version} · ${t("ui.authLoadingScreen.testnetPilot")}`}</p>
      <p className="mt-1 text-muted-foreground">{t("nativeApp.optional")}</p>
      <LinkWithCopy url={url} label={t("rider.apk.download")} target="_blank" />
      <p dir="ltr" className="mt-2 break-all text-start font-mono text-xs text-muted-foreground">SHA-256: {sha256}</p>
    </div>
  );
}
