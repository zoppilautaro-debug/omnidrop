"use client";

import { usePiAuth } from "@/contexts/pi-auth-context";
import { useTranslation } from "@/lib/i18n";

export function AuthLoadingScreen() {
  const { authMessage, hasError, reinitialize, isPiBrowser, enterPreviewMode } =
    usePiAuth();
  const { t } = useTranslation();

  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="max-w-md w-full px-6 text-center space-y-6">
        <div className="flex justify-center">
          {hasError ? (
            <div className="w-20 h-20 rounded-full bg-destructive/10 flex items-center justify-center">
              <svg
                className="w-10 h-10 text-destructive"
                fill="none"
                strokeWidth="2"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"
                />
              </svg>
            </div>
          ) : (
            <div className="relative">
              <div className="w-20 h-20 rounded-full border-4 border-primary/20" />
              <div
                className="absolute inset-0 w-20 h-20 rounded-full border-4 border-primary border-t-transparent animate-spin"
              />
            </div>
          )}
        </div>

        <div className="space-y-2">
          <h2 className="text-2xl font-semibold">
            {hasError ? t("auth.failed") : t("auth.title")}
          </h2>
          <p
            className={`text-sm ${
              hasError ? "text-destructive" : "text-muted-foreground"
            }`}
          >
            {authMessage}
          </p>
        </div>

        {hasError && (
          <button
            onClick={reinitialize}
            className="w-full px-6 py-3 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors font-medium"
          >
            {t("auth.retry")}
          </button>
        )}

        {(!isPiBrowser || hasError) && (
          <div className="space-y-3 pt-2">
            <button
              onClick={enterPreviewMode}
              className="w-full px-6 py-3 bg-secondary text-secondary-foreground rounded-lg hover:bg-secondary/80 transition-colors font-medium border border-border shadow-xs"
            >
              {t("auth.previewButton")}
            </button>
            <p className="text-xs text-muted-foreground">
              {t("auth.previewHint")}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

