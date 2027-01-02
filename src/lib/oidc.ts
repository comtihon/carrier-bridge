import { OidcClient, UserManager, type User, type UserManagerSettings } from "oidc-client-ts";
import { AUTH_ENABLED, OIDC_SCOPE, ZITADEL_ISSUER, ZITADEL_CLIENT_ID } from "./config";

let _manager: UserManager | null = null;

export function getUserManager(): UserManager {
  if (!_manager) {
    const settings: UserManagerSettings = {
      authority: ZITADEL_ISSUER,
      client_id: ZITADEL_CLIENT_ID,
      redirect_uri: `${window.location.origin}/callback`,
      post_logout_redirect_uri: window.location.origin,
      response_type: "code",
      scope: OIDC_SCOPE,
      // Renewed below instead: the library's own renewal gives up at the first
      // network error, and requests cannot wait for it.
      automaticSilentRenew: false,
      // Without a refresh token the library would try a hidden frame. Never.
      silent_redirect_uri: "",
      requestTimeoutInSeconds: 10,
    };
    _manager = new UserManager(settings);
  }
  return _manager;
}

// ─── Staying signed in ───────────────────────────────────────────────────────

/** `ended`: the provider renews no more. `signed-out`: the person asked for it. */
export type SignInStatus = "signed-in" | "ended" | "signed-out";

let status: SignInStatus = "signed-in";
const listeners = new Set<() => void>();

export const getSignInStatus = (): SignInStatus => status;

export function subscribeSignIn(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function setStatus(next: SignInStatus) {
  status = next;
  for (const listener of listeners) listener();
}

/*
 * What a request fails with when there is no token for it. Never the error of
 * the library: that one carries the refused refresh token (`ErrorResponse.form`).
 */
export class SignInEndedError extends Error {
  constructor() {
    super("Your sign-in has ended. Sign in again to continue.");
    this.name = "SignInEndedError";
  }
}

export class SignInUnreachableError extends Error {
  constructor() {
    super("The sign-in service cannot be reached. Try again in a moment.");
    this.name = "SignInUnreachableError";
  }
}

/** Renew this many seconds before the end, or in the last quarter of a token that lives shorter than four of these. */
const RENEW_BEFORE = 60;
/** How long a request waits between its attempts to renew. */
const REQUEST_RETRIES = [1_000, 3_000];
const MAX_BACKGROUND_WAIT = 60_000;
/** `setTimeout` overflows above this. */
const MAX_TIMEOUT = 2 ** 31 - 1;

/** Seconds the last renewed token lived; unknown after a page load. */
let lifetime = Infinity;
let renewal: Promise<User | null> | null = null;
/** Whose sign-in this tab had, for a sign-out after its tokens are gone. */
let lastSub: string | undefined;

const renewBefore = () => Math.min(RENEW_BEFORE, lifetime / 4);
const isDue = (user: User) =>
  !!user.refresh_token && user.expires_in !== undefined && user.expires_in <= renewBefore();

/** One renewal, shared by all who ask meanwhile: a refresh token may work only once. Null when it failed. */
function renew(): Promise<User | null> {
  renewal ??= attemptRenewal().finally(() => { renewal = null; });
  return renewal;
}

async function attemptRenewal(): Promise<User | null> {
  try {
    const user = await getUserManager().signinSilent();
    lifetime = user?.expires_in ?? Infinity;
    return user;
  } catch (err) {
    if (isRefusal(err)) await end();
    return null;
  }
}

/** Whether the provider said no, rather than being out of reach or out of order. */
function isRefusal(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === "ErrorResponse") {
    const code = String((err as { error?: unknown }).error);
    return /^(invalid|expired|unauthorized|unsupported|access_denied|(login|interaction|consent)_required)/i.test(code);
  }
  // It answered for somebody else, or for another sign-in.
  return /\b(in|from) id_token\b|^ID Token /.test(err.message);
}

/** Nobody is sent away here: what is typed on the page must survive until the person decides. */
async function end(): Promise<void> {
  if (status !== "signed-in") return;
  setStatus("ended");
  const manager = getUserManager();
  lastSub = (await manager.getUser())?.profile.sub;
  await manager.removeUser();
}

/** Somebody whose token can be used now. Throws one of the errors above. */
async function usableUser(retries: number[]): Promise<User> {
  for (let attempt = 0; ; attempt++) {
    const user = status === "signed-in" ? await getUserManager().getUser() : null;
    if (!user || (user.expired && !user.refresh_token)) {
      await end();
      throw new SignInEndedError();
    }
    if (!isDue(user)) return user;
    const renewed = await renew();
    if (status !== "signed-in") throw new SignInEndedError();
    if (renewed) return renewed;
    if (!user.expired) return user;
    const wait = retries[attempt];
    if (wait === undefined) throw new SignInUnreachableError();
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
}

/** The token for a request, renewed first when it is about to expire. Undefined only where sign-in is off. */
export async function getAccessToken(): Promise<string | undefined> {
  if (typeof window === "undefined" || !AUTH_ENABLED) return undefined;
  return (await usableUser(REQUEST_RETRIES)).access_token;
}

/** Whether this page load can go on with the sign-in the tab has. False: `login()`. */
export async function resumeSignIn(): Promise<boolean> {
  const user = await getUserManager().getUser();
  if (!user) return false;
  if (user.refresh_token && !(await ownsSignIn())) {
    await getUserManager().removeUser();
    return false;
  }
  try {
    await usableUser([]);
    return true;
  } catch (err) {
    // Out of reach is no reason to sign in again; the requests will retry.
    return err instanceof SignInUnreachableError;
  }
}

/**
 * Renew in time while the page is open, and at once when it comes back from a
 * time in which no timers ran (sleep, a frozen tab). Returns how to stop.
 */
export function keepSignedIn(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  let isStopped = false;

  async function check() {
    const user = await usableUser([]).catch(() => null);
    if (isStopped || status !== "signed-in") return;
    clearTimeout(timer);
    let wait: number;
    if (!user || isDue(user)) {
      wait = Math.min(5_000 * 2 ** failures++, MAX_BACKGROUND_WAIT);
    } else {
      failures = 0;
      if (user.expires_in === undefined) return;
      wait = Math.max(1, user.expires_in - (user.refresh_token ? renewBefore() : 0)) * 1_000;
    }
    timer = setTimeout(() => void check(), Math.min(wait, MAX_TIMEOUT));
  }

  const onVisible = () => { if (document.visibilityState === "visible") void check(); };
  const onOnline = () => void check();
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("online", onOnline);
  const channel = openChannel();
  if (channel) channel.onmessage = ({ data }: MessageEvent<unknown>) => void onSignedOutElsewhere(data);
  void check();

  return () => {
    isStopped = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("online", onOnline);
    channel?.close();
  };
}

// ─── Several tabs ────────────────────────────────────────────────────────────

const TAB_KEY = "carrier-bridge.tab";
let ownership: Promise<boolean> | null = null;

/**
 * False in a duplicated tab. The browser copies `sessionStorage` into it, and
 * two tabs with one refresh token look like theft to a provider that rotates
 * them: it ends the sign-in of both. So each tab holds a lock on a name of its
 * own, and a copy, which finds its name taken, signs in for itself.
 */
function ownsSignIn(): Promise<boolean> {
  ownership ??= (async () => {
    if (!navigator.locks) return true;
    const name = window.sessionStorage.getItem(TAB_KEY) ?? crypto.randomUUID();
    window.sessionStorage.setItem(TAB_KEY, name);
    return holdLock(`${TAB_KEY}.${name}`);
  })();
  return ownership;
}

/** Holds it until the page is gone. Waits a little: on a reload the page before may still have it. */
function holdLock(name: string): Promise<boolean> {
  return new Promise((resolve) => {
    const patience = new AbortController();
    const timer = setTimeout(() => patience.abort(), 1_000);
    navigator.locks.request(name, { signal: patience.signal }, () => {
      clearTimeout(timer);
      resolve(true);
      return new Promise<never>(() => {});
    }).catch(() => {
      clearTimeout(timer);
      // Any other reason than "taken" says nothing about a copy.
      resolve(!patience.signal.aborted);
    });
  });
}

function openChannel(): BroadcastChannel | null {
  return typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("carrier-bridge.sign-out");
}

/** Every tab has tokens of its own. Only those of the same person are forgotten: another may be signed in here. */
async function onSignedOutElsewhere(data: unknown) {
  const sub = (data as { sub?: unknown } | null)?.sub;
  const user = await getUserManager().getUser();
  if (status !== "signed-in" || !user || user.profile.sub !== sub) return;
  await forget("ended");
}

// ─── Signing out ─────────────────────────────────────────────────────────────

/** Forget the tokens, here first, and then have the provider revoke them. */
async function forget(next: "ended" | "signed-out"): Promise<User | null> {
  const manager = getUserManager();
  setStatus(next);
  const user = await manager.getUser();
  lastSub = user?.profile.sub ?? lastSub;
  await manager.removeUser();
  // A renewal under way stores what it gets, so it is forgotten once more.
  const last = (await renewal) ?? user;
  await manager.removeUser();
  if (last) await revoke(last);
  return last;
}

/** As good as it goes: not every provider can, and the tokens are forgotten here anyway. */
async function revoke(user: User): Promise<void> {
  const { settings, metadataService } = getUserManager();
  const client = new OidcClient(settings, metadataService);
  try {
    if (user.refresh_token) await client.revokeToken(user.refresh_token, "refresh_token");
    else await client.revokeToken(user.access_token, "access_token");
  } catch {
    // See above.
  }
}

/** Sign out here, in the person's other tabs, and at the provider where it offers that. */
export async function signOut(): Promise<void> {
  const manager = getUserManager();
  const sub = (await manager.getUser())?.profile.sub ?? lastSub;
  const channel = openChannel();
  if (sub) channel?.postMessage({ sub });
  channel?.close();
  const user = await forget("signed-out");
  try {
    if (await manager.metadataService.getEndSessionEndpoint()) {
      await manager.signoutRedirect({ id_token_hint: user?.id_token });
    }
  } catch {
    // The page says that the person is signed out, and it is true here.
  }
}

/**
 * Sign in, coming back to the same `#hash` afterwards — carrier sends people
 * to `<UI>/#approve-runner` or `#connect-app=<id>.<code>`, which must survive the
 * round trip.
 */
export async function login(): Promise<void> {
  const hash = window.location.hash;
  // What comes back is this tab's own, whosever copy it was.
  window.sessionStorage.removeItem(TAB_KEY);
  await getUserManager().signinRedirect(hash ? { state: { hash } } : undefined);
}

/** The `#hash` `login` was called from, if the callback carried one back. */
export function returnHash(state: unknown): string {
  const hash = (state as { hash?: unknown } | null | undefined)?.hash;
  // Only a fragment: the callback must never send the browser elsewhere.
  return typeof hash === "string" && /^#[\w=.-]+$/.test(hash) ? hash : "";
}
