'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

const GIS_SRC = 'https://accounts.google.com/gsi/client';
const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;

type GoogleCredentialResponse = { credential: string };

type GoogleIdentity = {
  accounts: {
    id: {
      initialize: (options: {
        client_id: string;
        callback: (response: GoogleCredentialResponse) => void;
        ux_mode?: 'popup' | 'redirect';
        use_fedcm_for_button?: boolean;
      }) => void;
      renderButton: (
        parent: HTMLElement,
        options: {
          type?: 'standard' | 'icon';
          theme?: 'outline' | 'filled_blue' | 'filled_black';
          size?: 'large' | 'medium' | 'small';
          text?: 'signin_with' | 'signup_with' | 'continue_with';
          shape?: 'rectangular' | 'pill';
          logo_alignment?: 'left' | 'center';
          width?: number;
          locale?: string;
        },
      ) => void;
    };
  };
};

declare global {
  interface Window {
    google?: GoogleIdentity;
  }
}

let gisPromise: Promise<GoogleIdentity> | null = null;

/** Loads Google Identity Services once per page. */
function loadGis(): Promise<GoogleIdentity> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google);
  if (gisPromise) return gisPromise;
  gisPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIS_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => (window.google ? resolve(window.google) : reject(new Error('GIS missing')));
    script.onerror = () => {
      gisPromise = null;
      script.remove();
      reject(new Error('GIS failed to load'));
    };
    document.head.appendChild(script);
  });
  return gisPromise;
}

type Props = {
  /** Receives the ID token to send to POST /auth/google. */
  onCredential: (idToken: string) => void;
  text?: 'signin_with' | 'signup_with' | 'continue_with';
  disabled?: boolean;
};

/**
 * Google's own "Sign in with Google" button (Google Identity Services). Renders nothing when
 * NEXT_PUBLIC_GOOGLE_CLIENT_ID is not set, so the page keeps working without it.
 */
export function GoogleSignInButton({ onCredential, text = 'signin_with', disabled = false }: Props) {
  const { t, i18n } = useTranslation('auth');
  const containerRef = useRef<HTMLDivElement>(null);
  const callbackRef = useRef(onCredential);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    callbackRef.current = onCredential;
  }, [onCredential]);

  const locale = i18n.language?.startsWith('en') ? 'en' : 'vi';

  useEffect(() => {
    if (!CLIENT_ID) return;
    let cancelled = false;
    loadGis()
      .then((google) => {
        const el = containerRef.current;
        if (cancelled || !el) return;
        google.accounts.id.initialize({
          client_id: CLIENT_ID,
          callback: (res) => callbackRef.current(res.credential),
          ux_mode: 'popup',
          use_fedcm_for_button: true,
        });
        el.innerHTML = '';
        // Google accepts a pixel width between 200 and 400.
        const width = Math.max(200, Math.min(400, Math.floor(el.clientWidth)));
        google.accounts.id.renderButton(el, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text,
          shape: 'rectangular',
          logo_alignment: 'center',
          width,
          locale,
        });
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [text, locale]);

  if (!CLIENT_ID) return null;

  return (
    <div>
      <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        {t('social.or')}
        <span className="h-px flex-1 bg-border" />
      </div>
      {failed ? (
        <p className="text-center text-xs text-muted-foreground" role="status">
          {t('social.unavailable')}
        </p>
      ) : (
        <div
          ref={containerRef}
          aria-busy={disabled}
          className={`flex min-h-10 w-full justify-center ${disabled ? 'pointer-events-none opacity-60' : ''}`}
        />
      )}
    </div>
  );
}
