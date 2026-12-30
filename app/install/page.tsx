import type { Metadata } from "next";
import { InstallPage } from "@/components/omnidrop/app-install";
import { ANDROID_APPS, type AppRole } from "@/lib/omnidrop/android-apps";

export const metadata: Metadata = { title: "OmniDrop π — Android" };

/** /install?app=customer|merchant|rider: opened in the phone's browser, it downloads that app by itself. */
export default async function Page({ searchParams }: { searchParams: Promise<{ app?: string | string[] }> }) {
  const { app } = await searchParams;
  return <InstallPage role={typeof app === "string" && Object.hasOwn(ANDROID_APPS, app) ? (app as AppRole) : "customer"} />;
}
