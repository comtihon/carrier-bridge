/** What a person sees when the sign-in ends, and when signing out. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const auth = vi.hoisted(() => ({ enabled: true }));
const oidc = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let status = "signed-in";
  return {
    getSignInStatus: () => status,
    subscribeSignIn: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    become: (next: string) => { status = next; for (const listener of listeners) listener(); },
    resumeSignIn: vi.fn(async () => true),
    keepSignedIn: vi.fn(() => () => {}),
    login: vi.fn(async () => {}),
    signOut: vi.fn(async () => {}),
  };
});
vi.mock("@/lib/oidc", () => oidc);
vi.mock("@/lib/config", async () => ({
  ...await vi.importActual<typeof import("@/lib/config")>("@/lib/config"),
  get AUTH_ENABLED() { return auth.enabled; },
}));

import { Providers } from "./Providers";
import { SignOutButton } from "./SignOutButton";

beforeEach(() => { auth.enabled = true; oidc.become("signed-in"); });
afterEach(() => { vi.clearAllMocks(); });

it("keeps the page and what is typed on it when the sign-in ends, until the person signs in again", async () => {
  render(<Providers><input aria-label="Message" /></Providers>);
  const field = await screen.findByLabelText("Message");
  fireEvent.change(field, { target: { value: "half a thought" } });
  expect(screen.queryByRole("alert")).toBeNull();

  act(() => oidc.become("ended"));
  expect(screen.getByRole("alert")).toHaveTextContent("Your sign-in has ended");
  expect(screen.getByLabelText("Message")).toBe(field);
  expect(field).toHaveValue("half a thought");
  expect(oidc.login).not.toHaveBeenCalled();

  oidc.login.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  fireEvent.click(screen.getByRole("button", { name: "Sign in again" }));
  expect(await screen.findByText(/cannot be reached/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Sign in again" }));
  expect(oidc.login).toHaveBeenCalledTimes(2);
  await waitFor(() => expect(screen.queryByText(/cannot be reached/)).toBeNull());
});

it("sends a page load without a sign-in to the provider", async () => {
  oidc.resumeSignIn.mockResolvedValueOnce(false);
  render(<Providers><p>app</p></Providers>);
  await waitFor(() => expect(oidc.login).toHaveBeenCalledOnce());
  expect(screen.queryByText("app")).toBeNull();
  expect(oidc.keepSignedIn).not.toHaveBeenCalled();
});

it("signs out after a question, and shows nothing of the app then", async () => {
  render(<Providers><SignOutButton /><p>app</p></Providers>);
  fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
  expect(oidc.signOut).not.toHaveBeenCalled();
  const dialog = screen.getByRole("dialog", { name: "Sign out?" });
  oidc.signOut.mockImplementationOnce(async () => { oidc.become("signed-out"); });
  fireEvent.click([...dialog.querySelectorAll("button")].find((b) => b.textContent === "Sign out")!);
  expect(await screen.findByRole("heading", { name: "You are signed out" })).toBeInTheDocument();
  expect(screen.queryByText("app")).toBeNull();
});

it("has nothing to do with sign-in where it is off", async () => {
  auth.enabled = false;
  render(<Providers><SignOutButton /><p>app</p></Providers>);
  expect(await screen.findByText("app")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
  expect(oidc.resumeSignIn).not.toHaveBeenCalled();
  expect(oidc.keepSignedIn).not.toHaveBeenCalled();
});
