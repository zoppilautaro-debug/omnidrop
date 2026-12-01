import type { ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Términos y Condiciones — OmniDrop π",
  description:
    "Condiciones de uso de OmniDrop π durante el piloto: roles, alcance y responsabilidades.",
};

const LAST_UPDATED = "29 de noviembre de 2026";

/** Public page: it renders without Pi login (see components/app-wrapper.tsx). */
export default function TermsPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 bg-background px-4 py-8 text-foreground">
      <Link
        href="/"
        className="w-fit rounded-lg border border-[#154036]/30 px-3 py-2 text-sm font-semibold text-[#154036] hover:bg-[#E8F2EF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#154036]"
      >
        ← Volver a OmniDrop π
      </Link>

      <header>
        <h1 className="text-2xl font-bold text-[#154036]">Términos y Condiciones</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          OmniDrop π · Última actualización: {LAST_UPDATED}
        </p>
        <p className="mt-2 text-sm font-semibold text-[#154036]">
          Independent application compatible with Pi Network
          <span className="block text-xs font-normal text-muted-foreground">
            Aplicación independiente compatible con Pi Network; no es un producto oficial de Pi Network.
          </span>
        </p>
      </header>

      <section className="rounded-2xl border border-[#D69E4E]/60 bg-[#FBF5EA] p-4 text-sm text-[#154036]">
        <p className="font-semibold">Servicio en etapa de prueba (piloto).</p>
        <p className="mt-1">
          OmniDrop π se ofrece hoy como demostración y piloto. Los saldos,
          pagos, comisiones y liquidaciones que aparecen en la app son
          simulados y no representan dinero real.
        </p>
      </section>

      <LegalSection title="1. Aceptación">
        <p>
          Al usar OmniDrop π aceptás estos términos y la{" "}
          <Link href="/privacy" className="font-semibold text-[#154036] underline underline-offset-4">
            Política de Privacidad
          </Link>
          . Si no estás de acuerdo, no uses la app.
        </p>
      </LegalSection>

      <LegalSection title="2. El servicio">
        <p>
          OmniDrop π es una plataforma que conecta a clientes con comercios
          locales y repartidores para delivery hiperlocal, compras rápidas y
          mandados, dentro del ecosistema de Pi Network. El piloto funciona en
          Mar del Plata, Argentina.
        </p>
        <p>
          <strong>Cumplimiento jurisdiccional.</strong> OmniDrop π opera
          exclusivamente en jurisdicciones donde los pagos en Pi están
          permitidos por la normativa local y por los Términos de Pi Network.
          No opera en regiones sancionadas ni donde los pagos digitales en Pi
          estén prohibidos o restringidos. Fuera del piloto de Mar del Plata,
          las demás ciudades que muestra la app son mercados en evaluación y
          solo se habilitarán después de una revisión legal en cada país.
        </p>
      </LegalSection>

      <LegalSection title="3. Roles">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>Cliente:</strong> hace pedidos y mandados, carga datos de
            entrega correctos y recibe el pedido entregando su código de
            entrega al rider solo cuando lo recibe.
          </li>
          <li>
            <strong>Comercio:</strong> es responsable de sus productos, precios,
            disponibilidad, calidad y de preparar los pedidos que acepta.
          </li>
          <li>
            <strong>Rider (repartidor):</strong> retira y entrega pedidos de
            forma independiente, verificando los códigos de retiro y de
            entrega, y respeta las normas de tránsito y seguridad.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="4. Uso en piloto y demo">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            Las funciones pueden cambiar, interrumpirse o reiniciarse sin aviso
            previo mientras dure el piloto.
          </li>
          <li>Los datos de demostración pueden borrarse.</li>
          <li>
            Los puntos $OMNI son beneficios promocionales dentro de la app: no
            son dinero ni un token, no tienen valor de cambio y no se promete
            su conversión futura.
          </li>
          <li>
            OmniDrop π nunca te va a pedir tu frase semilla (passphrase) ni las
            claves privadas de tu wallet.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="5. Pagos">
        <p>
          Hoy no se procesan pagos reales. Cuando se habiliten pagos con Pi, se
          van a realizar mediante los mecanismos oficiales de Pi Network y vas a
          confirmar cada pago desde Pi Browser. Las condiciones de cobro,
          cancelación y reembolso se van a publicar antes de habilitarlos.
        </p>
      </LegalSection>

      <LegalSection title="6. Uso correcto">
        <p>
          No está permitido usar la app para actividades ilegales, enviar
          productos prohibidos, suplantar a otras personas, manipular pedidos o
          códigos, ni intentar acceder a cuentas o datos ajenos. Podemos
          suspender cuentas que incumplan estas reglas.
        </p>
      </LegalSection>

      <LegalSection title="7. Alcance de responsabilidad">
        <p>
          OmniDrop π actúa como intermediario entre clientes, comercios y
          riders. Durante el piloto, el servicio se ofrece &quot;tal cual&quot;,
          sin garantía de disponibilidad continua. En la medida en que lo
          permita la ley aplicable, OmniDrop π no responde por los productos
          que venden los comercios ni por daños derivados de un uso indebido de
          la app.
        </p>
      </LegalSection>

      <LegalSection title="8. Cambios">
        <p>
          Podemos actualizar estos términos. Vamos a cambiar la fecha de arriba
          y, cuando el cambio sea importante, te lo vamos a avisar dentro de la
          app.
        </p>
      </LegalSection>

      <LegalSection title="9. Contacto">
        <p>
          El canal oficial de contacto se va a publicar en esta página antes
          del lanzamiento abierto del piloto.
        </p>
      </LegalSection>

      <footer className="flex flex-wrap gap-4 border-t border-border pt-4 text-sm">
        <Link href="/privacy" className="font-semibold text-[#154036] underline underline-offset-4">
          Política de Privacidad
        </Link>
        <Link href="/" className="font-semibold text-[#154036] underline underline-offset-4">
          Volver al inicio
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
