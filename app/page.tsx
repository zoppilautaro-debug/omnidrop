"use client"

import { OmnidropApp } from "@/components/omnidrop/omnidrop-app";

import { useState } from 'react';

export default function HomePage() {
  const [isDemoMode, setIsDemoMode] = useState(false);

  const handleDemoMode = () => {
    setIsDemoMode(true);
  };

  return (
    <div>
      {!isDemoMode && (
        <button
          onClick={handleDemoMode}
          style={{ position: 'fixed', top: '20px', right: '20px', zIndex: 1000, padding: '10px 20px', backgroundColor: '#2a8a8f', color: 'white', border: 'none', borderRadius: '5px', cursor: 'pointer' }}
        >
          Entrar en Modo Vista Previa (Demo)
        </button>
      )}
      <OmnidropApp />
    </div>
  );
}
