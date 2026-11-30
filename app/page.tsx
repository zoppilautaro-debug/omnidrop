"use client"

import { OmnidropApp } from "@/components/omnidrop/omnidrop-app";

// The preview/demo entry lives in the auth screen (components/auth-loading-screen.tsx);
// once inside, the demo tools are in the top strip ("Demo ▾").
export default function HomePage() {
  return <OmnidropApp />;
}
