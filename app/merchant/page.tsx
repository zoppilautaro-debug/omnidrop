"use client"

import { OmnidropApp } from "@/components/omnidrop/omnidrop-app";

// Direct entry to Merchant; the role bar above still switches roles.
export default function MerchantPage() {
  return <OmnidropApp initialRole="merchant" />;
}
