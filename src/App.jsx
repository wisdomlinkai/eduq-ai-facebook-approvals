/**
 * App - Facebook Approvals
 *
 * Standalone admin dashboard with Cognito OAuth authentication.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchAuthSession,
  getCurrentUser,
  signInWithRedirect,
  signOut,
} from 'aws-amplify/auth';
import FacebookApprovals from './FacebookApprovals.jsx';
import './App.css';

const AUTH_STATES = {
  LOADING: 'loading',
  UNAUTHENTICATED: 'unauthenticated',
  AUTHENTICATED: 'authenticated',
  DENIED: 'denied',
  SIGNED_OUT: 'signed_out',
  ERROR: 'error',
};

const SIGNED_OUT_STORAGE_KEY = 'facebook-approvals-signed-out';

const isOAuthCallback = () => {
  const params = new URLSearchParams(window.location.search);
  return params.has('code') || params.has('error');
};

const wait = (milliseconds) => new Promise((resolve) => {
  window.setTimeout(resolve, milliseconds);
});

export default function App() {
  const [user, setUser] = useState(null);
  const [authState, setAuthState] = useState(() => (
    window.sessionStorage.getItem(SIGNED_OUT_STORAGE_KEY) === '1'
      ? AUTH_STATES.SIGNED_OUT
      : AUTH_STATES.LOADING
  ));
  const [error, setError] = useState(null);
  const loginStartedRef = useRef(false);
  const authCheckStartedRef = useRef(false);

  const checkAuth = useCallback(async () => {
    const callbackInProgress = isOAuthCallback();

    try {
      // Amplify finishes the OAuth code exchange asynchronously. Retry briefly
      // when returning from Cognito instead of starting a second login flow.
      let lastError;
      for (let attempt = 0; attempt < (callbackInProgress ? 6 : 1); attempt += 1) {
        try {
          const currentUser = await getCurrentUser();
          const session = await fetchAuthSession();
          const idToken = session.tokens?.idToken;

          if (!idToken) {
            throw new Error('No ID token');
          }

          const rawGroups = idToken.payload?.['cognito:groups'];
          const groups = Array.isArray(rawGroups)
            ? rawGroups
            : (rawGroups ? [rawGroups] : []);
          const isAdmin = groups.includes('Admins') || groups.includes('SuperAdmins');

          if (!isAdmin) {
            setUser(null);
            setError('Access denied. Admin privileges required.');
            setAuthState(AUTH_STATES.DENIED);
            return;
          }

          setUser({
            email: currentUser.signInDetails?.loginId || currentUser.username,
            userId: currentUser.userId,
            groups,
            isSuperAdmin: groups.includes('SuperAdmins'),
          });
          window.sessionStorage.removeItem(SIGNED_OUT_STORAGE_KEY);
          setError(null);
          setAuthState(AUTH_STATES.AUTHENTICATED);
          return;
        } catch (authError) {
          lastError = authError;
          if (attempt < 5) {
            await wait(400);
          }
        }
      }

      throw lastError;
    } catch (authError) {
      // A stale local session can survive an interrupted OAuth flow. Clear it
      // before starting another redirect, otherwise Cognito rejects the second
      // attempt with UserAlreadyAuthenticatedException.
      const message = authError?.message?.toLowerCase() || '';
      const staleSession = !callbackInProgress
        && (message.includes('needs to be authenticated') || message.includes('no id token'));

      if (staleSession) {
        // Keep the next page load from immediately starting OAuth again while
        // Cognito finishes clearing the stale browser session.
        window.sessionStorage.setItem(SIGNED_OUT_STORAGE_KEY, '1');
        try {
          await signOut();
        } catch (logoutError) {
          console.info('[App] Could not clear stale local session:', logoutError?.message);
        }
        setUser(null);
        setAuthState(AUTH_STATES.SIGNED_OUT);
        return;
      }

      console.info('[App] Authentication check did not find a valid session:', authError?.message);
      setUser(null);
      setAuthState(AUTH_STATES.UNAUTHENTICATED);
    }
  }, []);

  useEffect(() => {
    if (window.sessionStorage.getItem(SIGNED_OUT_STORAGE_KEY) === '1') {
      return undefined;
    }
    if (authCheckStartedRef.current) return undefined;
    authCheckStartedRef.current = true;
    checkAuth();
    return undefined;
  }, [checkAuth]);

  useEffect(() => {
    if (authState !== AUTH_STATES.UNAUTHENTICATED || loginStartedRef.current) {
      return undefined;
    }

    loginStartedRef.current = true;
    setAuthState(AUTH_STATES.LOADING);

    signInWithRedirect().catch(async (loginError) => {
      loginStartedRef.current = false;

      if (loginError?.name === 'UserAlreadyAuthenticatedException') {
        // Another redirect or an earlier callback completed the login. Re-check
        // the session rather than reporting a false login failure.
        await checkAuth();
        return;
      }

      console.error('[App] Login error:', loginError);
      setError('Failed to initiate login. Please try again.');
      setAuthState(AUTH_STATES.ERROR);
    });

    return undefined;
  }, [authState, checkAuth]);

  const handleLogin = async () => {
    window.sessionStorage.removeItem(SIGNED_OUT_STORAGE_KEY);
    setError(null);
    setAuthState(AUTH_STATES.UNAUTHENTICATED);
  };

  const handleLogout = async () => {
    window.sessionStorage.setItem(SIGNED_OUT_STORAGE_KEY, '1');
    setUser(null);
    setError(null);
    setAuthState(AUTH_STATES.LOADING);

    try {
      // Global sign-out clears the Cognito session rather than only React state.
      await signOut({ global: true });
    } catch (logoutError) {
      console.warn('[App] Global logout failed; clearing local session:', logoutError?.message);
      try {
        await signOut();
      } catch (localLogoutError) {
        console.warn('[App] Local logout also failed:', localLogoutError?.message);
      }
    } finally {
      // Do not reload or immediately auto-login. A reload caused the old flow
      // to race signOut and call signInWithRedirect with an existing user.
      setAuthState(AUTH_STATES.SIGNED_OUT);
    }
  };

  if (authState === AUTH_STATES.LOADING) {
    return (
      <div className="app-loading">
        <div className="spinner"></div>
        <p>Loading...</p>
      </div>
    );
  }

  if (authState === AUTH_STATES.DENIED) {
    return (
      <div className="app-error">
        <div className="app-error__icon">!</div>
        <h1>Access Denied</h1>
        <p>{error}</p>
        <p className="app-error__hint">
          You need Admin or SuperAdmin privileges to access this page.
        </p>
        <button onClick={handleLogout} className="btn btn--secondary">
          Sign Out
        </button>
      </div>
    );
  }

  if (authState === AUTH_STATES.SIGNED_OUT) {
    return (
      <div className="app-error">
        <h1>Signed Out</h1>
        <p>Your Cognito session has been cleared.</p>
        <button onClick={handleLogin} className="btn btn--secondary">
          Sign In
        </button>
      </div>
    );
  }

  if (authState === AUTH_STATES.ERROR) {
    return (
      <div className="app-error">
        <h1>Authentication Error</h1>
        <p>{error}</p>
        <button onClick={handleLogin} className="btn btn--secondary">
          Try Again
        </button>
      </div>
    );
  }

  if (authState === AUTH_STATES.UNAUTHENTICATED) {
    return (
      <div className="app-loading">
        <div className="spinner"></div>
        <p>Redirecting to login...</p>
      </div>
    );
  }

  return <FacebookApprovals user={user} onLogout={handleLogout} />;
}
