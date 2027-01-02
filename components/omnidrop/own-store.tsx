"use client";

import { useEffect, useState, type ComponentProps, type FormEvent } from "react";
import { Camera, Check, ChevronRight, Circle, MapPin, Save, Store as StoreIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMerchantOperations } from "@/contexts/merchant-operations-context";
import { useTranslation } from "@/lib/i18n";
import type { Coordinates } from "@/lib/omnidrop/data";
import { isOpenStatus, isPublished, readOwnStore, STORE_LIMITS, type OwnStore, type StoreType } from "@/lib/omnidrop/own-stores";
import { shrinkPhoto } from "@/lib/omnidrop/photo";
import { callApi } from "@/lib/omnidrop/session-client";
import { EMAIL_PATTERN, PHONE_PATTERN } from "@/lib/omnidrop/signup";
import { ReviewBadge, SIGNUP_INPUT, SIGNUP_LABEL, StoreTypeSelect } from "./signup-parts";

/**
 * The own store of a merchant, in its panel (/api/stores): how its review goes, what is still
 * missing, and its details. The menu, the promotions and the hours are the ones of any store.
 */

interface StoreForm {
  name: string;
  type: StoreType;
  address: string;
  tagline: string;
  eta: string;
  city: string;
  email: string;
  contact: string;
  coordinates?: Coordinates;
}

/** Why it could not be saved, in words that already exist. */
const PROBLEMS: Record<string, string> = {
  invalid_request: "merchant.invalidStoreDetails",
  outside_area: "customer.point.outside",
  rate_limited: "pilotAccess.wait",
  unauthorized: "pilotAccess.signInAgain",
  session_revoked: "pilotAccess.signInAgain",
};
const PHOTO_SIDE = 1280;
const PHOTO_MAX_CHARS = 490_000;
/** The one the customers see: square, on its card and over its menu. */
const PUBLIC_PHOTO_SIDE = 800;
const PUBLIC_PHOTO_MAX_CHARS = 180_000;

const FILE_LABEL =
  "flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg border border-dashed border-pi-violet-700/50 px-3 py-2 text-sm font-semibold text-pi-violet-700 has-disabled:opacity-60 has-focus-visible:outline-2";

/** What the merchant writes lives here, above the tabs: going to the hours and back does not lose it. */
export function useOwnStore(storeId: string, enabled: boolean) {
  const { t } = useTranslation();
  const { applyOwnStore, savePhoto } = useMerchantOperations();
  const [form, setForm] = useState<StoreForm | null>(null);
  const [photo, setPhoto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let timer: number | undefined;
    async function load() {
      const store = await callApi("/api/stores").then(({ data }) => data.store, () => null);
      if (stopped) return;
      const shown = store?.id === storeId ? readOwnStore(store) : null;
      if (!shown) {
        timer = window.setTimeout(load, 8_000);
        return;
      }
      applyOwnStore(storeId, shown);
      const { name, type, address, tagline, eta, coordinates } = shown;
      setForm({
        name, type, address, tagline, eta, ...(coordinates && { coordinates }),
        city: store.city ?? "", email: store.email ?? "", contact: store.contact ?? "",
      });
      setPhoto(store.document === true);
    }
    void load();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [enabled, storeId, applyOwnStore]);

  async function send(body: Record<string, unknown>, done: string) {
    setBusy(true);
    setNotice(null);
    const data = await callApi("/api/stores", body).then((answer) => answer.data, () => null);
    const saved = data?.ok === true;
    const shown = saved && data.store ? readOwnStore(data.store) : null;
    if (shown) applyOwnStore(storeId, shown);
    setNotice({ ok: saved, text: t(saved ? done : PROBLEMS[data?.reason] ?? "common.notConfirmed") });
    setBusy(false);
    return saved;
  }

  return {
    form, photo, busy, notice,
    change: (values: Partial<StoreForm>) => {
      setForm((current) => current && { ...current, ...values });
      setNotice(null);
    },
    save: (values: Partial<StoreForm> = {}) => send({ action: "save", ...form, ...values }, "merchant.storeSaved"),
    async sendPhoto(file: File) {
      const image = await shrinkPhoto(file, PHOTO_SIDE, PHOTO_MAX_CHARS).catch(() => null);
      if (!image) return setNotice({ ok: false, text: t("ui.merchantView.theImageCouldNotBeRead") });
      if (await send({ action: "document", image }, "signup.fileAttached")) setPhoto(true);
    },
    /** The photo or logo for the customers; null takes it off. */
    async publishPhoto(file: File | null) {
      const image = file && await shrinkPhoto(file, PUBLIC_PHOTO_SIDE, PUBLIC_PHOTO_MAX_CHARS, true).catch(() => null);
      if (file && !image) return setNotice({ ok: false, text: t("ui.merchantView.theImageCouldNotBeRead") });
      setBusy(true);
      setNotice(null);
      const saved = await savePhoto(storeId, image);
      setNotice({ ok: saved, text: t(saved ? "merchant.storeSaved" : "common.notConfirmed") });
      setBusy(false);
    },
  };
}

type OwnStoreState = ReturnType<typeof useOwnStore>;

/** What the customers see of it today, in one line. */
export function storeStatusText(store: OwnStore): string {
  if (!isOpenStatus(store.status)) return "operators.closed";
  if (store.status === "draft") return "ownStore.fix";
  if (store.status === "pending") return "ownStore.created";
  return isPublished(store) ? "ownStore.live" : "ownStore.noPoint";
}

/** What the team wrote when it gave it back or rejected it. */
function Reason({ store }: { store: OwnStore }) {
  const { t } = useTranslation();
  if (!store.note || store.status === "approved") return null;
  return (
    <p className="rounded-xl bg-white/70 p-3">
      <strong>{t("ui.merchantView.reason")}</strong> <bdi className="[overflow-wrap:anywhere]">{store.note}</bdi>
    </p>
  );
}

/** The store this account signed up, also a closed one. Null while it is not known, or when there is none. */
export function useMyStore() {
  const [store, setStore] = useState<(OwnStore & { id: string }) | null>(null);
  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    async function load() {
      const data = await callApi("/api/stores").then((answer) => answer.data, () => null);
      if (stopped) return;
      if (data?.ok) setStore(data.store ?? data.closed ?? null);
      else timer = window.setTimeout(load, 8_000);
    }
    void load();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, []);
  return store;
}

/**
 * That store on the screens before its panel: how it goes and, where no key is asked (Mainnet),
 * the way in. `closed`: the screen already says, above, that its access ended.
 */
export function MyStoreCard({ closed = false, onOpen }: { closed?: boolean; onOpen?: (storeId: string) => void }) {
  const { t } = useTranslation();
  const store = useMyStore();
  if (!store) return null;
  const open = isOpenStatus(store.status);
  return (
    <section className="mb-5 flex flex-col gap-3 rounded-xl border border-pi-gold-400/60 bg-pi-gold-100 p-4 text-sm text-pi-violet-900 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="min-w-0 text-base font-bold"><bdi>{store.name}</bdi></h2>
        <ReviewBadge status={store.status} className="bg-white/80" />
      </div>
      {(open || !closed) && <p>{t(storeStatusText(store))}</p>}
      <Reason store={store} />
      {onOpen && open && (
        <Button type="button" className="h-auto min-h-11 w-full whitespace-normal" onClick={() => onOpen(store.id)}>{t("ownStore.open")}</Button>
      )}
    </section>
  );
}

/** How its review goes and what is still missing. Published and complete, only the first line. */
export function OwnStoreNotice({ storeId, photo, onOpen }: {
  storeId: string;
  photo: boolean;
  onOpen: (page: "store" | "store/hours" | "menu") => void;
}) {
  const { t } = useTranslation();
  const { ownStores, products, isProductRemoved, getStorePhoto, hours } = useMerchantOperations();
  const store = ownStores[storeId];
  if (!store) return null;
  const steps = [
    { page: "store", label: "merchant.storeDetails", done: store.address.length >= 4 && store.coordinates !== undefined },
    { page: "store", label: "ownStore.publicPhoto", done: getStorePhoto(storeId) !== undefined },
    { page: "store/hours", label: "storeHours.title", done: hours.storeSchedules[storeId] !== undefined },
    { page: "menu", label: "merchant.menuTitle", done: products.some((product) => product.storeId === storeId && !isProductRemoved(product.id)) },
    { page: "store", label: "ownStore.photo", done: photo },
  ] as const;
  const complete = steps.every((step) => step.done);
  return (
    <section role="status" className="flex flex-col gap-3 rounded-2xl border border-pi-gold-400/60 bg-pi-gold-100 p-4 text-sm text-pi-violet-900">
      <ReviewBadge status={store.status} className="self-start bg-white/80" />
      <p className="font-semibold">{t(storeStatusText(store))}</p>
      <Reason store={store} />
      {!(complete && isPublished(store)) && (
        <ul className="overflow-hidden rounded-xl bg-white/70">
          {steps.map(({ page, label, done }) => (
            <li key={label} className="border-b border-pi-gold-400/30 last:border-0">
              <button type="button" onClick={() => onOpen(page)} className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-start font-medium">
                {done
                  ? <Check className="size-5 shrink-0 text-pi-violet-700" aria-hidden="true" />
                  : <Circle className="size-5 shrink-0 text-pi-gold-700" aria-hidden="true" />}
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{t(label)}</span>
                <ChevronRight className="size-4 shrink-0 rtl:-scale-x-100" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** "My store" of an own store: everything the customers will see, and how the team reaches its owner. */
export function OwnStoreForm({ storeId, state, onMap }: { storeId: string; state: OwnStoreState; onMap: () => void }) {
  const { t } = useTranslation();
  const { ownStores, getStorePhoto } = useMerchantOperations();
  const { form, photo, busy, notice, change, save, sendPhoto, publishPhoto } = state;
  const publicPhoto = getStorePhoto(storeId);
  if (!form) return <p role="status" className="py-6 text-center text-sm text-muted-foreground">{t("common.wait")}</p>;

  const field = (label: string, name: Exclude<keyof StoreForm, "type" | "coordinates">, props: ComponentProps<"input"> = {}) => (
    <label className={SIGNUP_LABEL}>{t(label)}
      <input dir="auto" className={SIGNUP_INPUT} value={form[name]} onChange={(event) => change({ [name]: event.target.value })} {...props} />
    </label>
  );

  const fileInput = (onFile: (file: File) => void) => (
    <input
      type="file"
      accept="image/*"
      disabled={busy}
      className="sr-only"
      onChange={(event) => {
        const file = event.target.files?.[0];
        // The same file again must also count.
        event.target.value = "";
        if (file) onFile(file);
      }}
    />
  );

  return (
    <form
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void save();
      }}
      className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4"
    >
      <h3 className="flex items-center gap-2 font-bold"><StoreIcon className="size-5 text-pi-violet-700" aria-hidden="true" />{t("merchant.storeDetails")}</h3>
      <div className="flex items-center gap-3">
        {publicPhoto && (
          // eslint-disable-next-line @next/next/no-img-element -- already small, from /api/stores/photo
          <img src={publicPhoto} alt="" className="size-20 shrink-0 rounded-2xl border border-border object-cover" />
        )}
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <label className={FILE_LABEL}>
            {publicPhoto ? <Check className="size-5 shrink-0" aria-hidden="true" /> : <Camera className="size-5 shrink-0" aria-hidden="true" />}
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              {t("ownStore.publicPhoto")}{publicPhoto && ` · ${t("signup.fileChange")}`}
            </span>
            {fileInput((file) => void publishPhoto(file))}
          </label>
          {publicPhoto && (
            <button type="button" disabled={busy} onClick={() => void publishPhoto(null)} className="min-h-9 text-xs font-medium text-destructive">
              {t("ui.merchantView.removePhoto")}
            </button>
          )}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        {field("signup.storeName", "name", { required: true, minLength: 2, maxLength: STORE_LIMITS.name })}
        {ownStores[storeId]?.status === "approved" && <p className="text-xs text-muted-foreground">{t("ownStore.rename")}</p>}
      </div>
      <StoreTypeSelect value={form.type} onChange={(type) => change({ type })} />
      {field("merchant.storeDescription", "tagline", { maxLength: STORE_LIMITS.tagline })}
      {field("merchant.estimatedTime", "eta", { maxLength: STORE_LIMITS.eta, placeholder: "20–30 min" })}
      {field("signup.address", "address", { required: true, minLength: 4, maxLength: STORE_LIMITS.address, autoComplete: "street-address" })}
      <Button
        type="button"
        variant="outline"
        disabled={busy}
        onClick={onMap}
        className={`h-auto min-h-11 w-full whitespace-normal font-semibold ${
          form.coordinates ? "border-pi-violet-700/40 text-pi-violet-700" : "border-pi-gold-400 bg-pi-gold-100 text-pi-violet-900"
        }`}
      >
        {form.coordinates ? <Check className="size-4" aria-hidden="true" /> : <MapPin className="size-4" aria-hidden="true" />}
        {t(form.coordinates ? "customer.point.confirmed" : "customer.point.mark")}
      </Button>
      {field("signup.email", "email", { required: true, type: "email", dir: "ltr", maxLength: 120, pattern: EMAIL_PATTERN, autoComplete: "email" })}
      {field("signup.contact", "contact", { required: true, type: "tel", dir: "ltr", maxLength: 40, pattern: PHONE_PATTERN, autoComplete: "tel" })}
      {field("signup.city", "city", { required: true, minLength: 2, maxLength: 80 })}
      <div className="flex flex-col gap-1.5">
        <label className={FILE_LABEL}>
          {photo ? <Check className="size-5 shrink-0" aria-hidden="true" /> : <Camera className="size-5 shrink-0" aria-hidden="true" />}
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            {t("ownStore.photo")}{photo && ` · ${t("signup.fileChange")}`}
          </span>
          {fileInput((file) => void sendPhoto(file))}
        </label>
        <p className="text-xs text-muted-foreground">{t("ownStore.photoNote")}</p>
      </div>
      {notice && (
        <p role={notice.ok ? "status" : "alert"} className={`text-sm font-semibold ${notice.ok ? "text-pi-violet-700" : "text-destructive"}`}>
          {notice.text}
        </p>
      )}
      <Button type="submit" disabled={busy} className="h-auto min-h-11 whitespace-normal">
        <Save className="size-4" aria-hidden="true" />
        {t(busy ? "common.saving" : "merchant.saveStoreDetails")}
      </Button>
    </form>
  );
}
