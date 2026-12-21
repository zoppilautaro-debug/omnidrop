"use client"

import { OmnidropApp } from "@/components/omnidrop/omnidrop-app";

// Direct entry to Rider; the role bar above still switches roles.
export default function RiderPage() {
  return <OmnidropApp initialRole="rider" />;
}
