import type { Metadata } from "next";
import Content from "./content";

export const metadata: Metadata = {
  title: "Términos y Condiciones — OmniDrop π",
  description:
    "Condiciones de uso de OmniDrop π durante el piloto: roles, alcance y responsabilidades.",
};

export default function TermsPage() {
  return <Content />;
}
