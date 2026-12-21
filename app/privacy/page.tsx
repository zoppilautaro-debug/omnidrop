import type { Metadata } from "next";
import Content from "./content";

export const metadata: Metadata = {
  title: "Política de Privacidad — OmniDrop π",
  description:
    "Qué datos procesa OmniDrop π, para qué los usa y qué nunca te pide.",
};

export default function PrivacyPage() {
  return <Content />;
}
