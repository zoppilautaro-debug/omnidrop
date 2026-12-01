import type { ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Política de Privacidad — OmniDrop π",
  description:
    "Qué datos procesa OmniDrop π, para qué los usa y qué nunca te pide.",
};

const LAST_UPDATED = "29 de noviembre de 2026";

/** Public page: it renders without Pi login (see components/app-wrapper.tsx). */
export default function PrivacyPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 bg-background px-4 py-8 text-foreground">
      <Link
        href="/"
        className="w-fit rounded-lg border border-[#154036]/30 px-3 py-2 text-sm font-semibold text-[#154036] hover:bg-[#E8F2EF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#154036]"
      >
        ← Volver a OmniDrop π
      </Link>

      <header>
        <h1 className="text-2xl font-bold text-[#154036]">Política de Privacidad</h1>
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

      <section className="rounded-2xl border border-[#E8833A]/60 bg-[#FDF3EC] p-4 text-sm text-[#154036]">
        <p className="font-semibold">OmniDrop π está en etapa de prueba (piloto).</p>
        <p className="mt-1">
          Hoy no se procesan pagos reales. Los saldos, cobros, comisiones y
          liquidaciones que ves en la app son simulados y sirven solo para
          probar el servicio.
        </p>
      </section>

      <LegalSection title="1. Qué es OmniDrop π">
        <p>
          OmniDrop π es una app de delivery hiperlocal, compras rápidas y
          mandados dentro del ecosistema de Pi Network. El piloto funciona en
          Mar del Plata, Argentina. Conecta a clientes, comercios y repartidores
          (riders).
        </p>
        <p>
          Las demás ciudades que muestra la app son mercados en evaluación:
          solo se habilitarán en jurisdicciones donde los pagos en Pi estén
          permitidos y después de una revisión legal en cada país (ver los
          Términos y Condiciones). Cuando eso ocurra, el tratamiento de datos
          respetará también la normativa de privacidad local.
        </p>
      </LegalSection>

      <LegalSection title="2. Qué datos procesamos">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>Tu usuario de Pi Network:</strong> nombre de usuario e
            identificador que Pi Network nos comparte cuando iniciás sesión y
            aceptás compartirlos.
          </li>
          <li>
            <strong>Direcciones:</strong> la dirección de entrega que cargás y,
            en los mandados, las direcciones de retiro y entrega.
          </li>
          <li>
            <strong>Pedidos:</strong> productos, montos, estado del pedido,
            historial de eventos y códigos de retiro y de entrega.
          </li>
          <li>
            <strong>Datos operativos de comercios y riders:</strong> catálogo,
            turnos agendados, vehículo, número de póliza informado e incidentes
            reportados.
          </li>
          <li>
            <strong>Ubicación del rider:</strong> si el rider da permiso en su
            dispositivo, usamos su ubicación mientras tiene el turno iniciado,
            para mostrar la ruta y registrar la llegada al comercio. Se deja de
            usar al finalizar el turno.
          </li>
          <li>
            <strong>Consultas de ayuda:</strong> el motivo y el detalle que
            escribís al pedir ayuda.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="3. Para qué los usamos">
        <ul className="list-disc space-y-1 pl-5">
          <li>Tomar, preparar, retirar y entregar tus pedidos.</li>
          <li>Mostrar el seguimiento del pedido a quienes participan en él.</li>
          <li>Resolver consultas e incidentes.</li>
          <li>Probar y mejorar el servicio durante el piloto.</li>
        </ul>
        <p>No vendemos tus datos ni los usamos para publicidad de terceros.</p>
      </LegalSection>

      <LegalSection title="4. Dónde se guardan">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>En tu dispositivo:</strong> en el modo de prueba, la
            información se guarda en el almacenamiento del navegador. Podés
            borrarla limpiando los datos del sitio.
          </li>
          <li>
            <strong>En la infraestructura de Pi Network / App Studio:</strong>{" "}
            cuando iniciás sesión con Pi, tus datos de la app pueden guardarse
            asociados a tu cuenta en esa plataforma.
          </li>
          <li>
            <strong>Mapas:</strong> los mapas se cargan desde OpenStreetMap. Al
            verlos, tu dispositivo se conecta a sus servidores.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="5. Pagos y tu wallet">
        <p>
          <strong>
            OmniDrop π nunca te va a pedir ni guardar tu frase semilla
            (passphrase) ni las claves privadas de tu wallet.
          </strong>{" "}
          Si alguien te las pide en nombre de OmniDrop π, es un intento de
          fraude: no las compartas.
        </p>
        <p>
          Cuando se habiliten pagos con Pi, se van a hacer a través de los
          mecanismos oficiales de Pi Network, y vas a confirmar cada pago desde
          Pi Browser. Mientras tanto, todos los montos son de prueba.
        </p>
        <p>
          Los puntos $OMNI son beneficios promocionales dentro de la app. No
          son dinero ni un token, y no tienen valor de cambio.
        </p>
      </LegalSection>

      <LegalSection title="6. Con quién se comparten">
        <p>
          Solo con quienes participan en tu pedido y en la medida necesaria: el
          comercio ve lo que pediste y la dirección de entrega; el rider ve las
          direcciones de retiro y entrega; el equipo de soporte ve el pedido
          cuando hay una consulta o un incidente.
        </p>
      </LegalSection>

      <LegalSection title="7. Tus derechos">
        <p>
          Podés pedir acceder a tus datos, corregirlos o eliminarlos, conforme
          a la normativa de protección de datos aplicable.
        </p>
        <p>
          El canal oficial de contacto para estas solicitudes se va a publicar
          en esta página antes del lanzamiento abierto del piloto.
        </p>
      </LegalSection>

      <LegalSection title="8. Cambios a esta política">
        <p>
          Si cambiamos esta política, vamos a actualizar la fecha de arriba y,
          cuando el cambio sea importante, te lo vamos a avisar dentro de la
          app.
        </p>
      </LegalSection>

      <footer className="flex flex-wrap gap-4 border-t border-border pt-4 text-sm">
        <Link href="/terms" className="font-semibold text-[#154036] underline underline-offset-4">
          Términos y Condiciones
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
