import { expect, test, vi } from "vitest";
import { ApiError, ChatApi, SessionApi, type Host } from "./api";

async function newSession(host: Host): Promise<[ChatApi, unknown]> {
  const api = new ChatApi(host);
  return [api, await api.begin({ visibility: "private" }).catch((reason: unknown) => reason)];
}

async function message(host: Host): Promise<[ChatApi, unknown]> {
  const api = new SessionApi(host, "demo");
  return [api, await api.sendMessage("hello", "queue").catch((reason: unknown) => reason)];
}

test.each([
  ["a new session", newSession],
  ["a message", message],
])("%s the host has no token for is not sent, not repeated, and surely not done", async (_, ask) => {
  const send = vi.fn<typeof fetch>();
  const getToken = vi.fn(() => Promise.reject(new Error("Your sign-in has ended")));
  const [api, error] = await ask({ baseUrl: "http://fake", getToken, fetch: send });
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ status: 401, message: "Your sign-in has ended" });
  expect(getToken).toHaveBeenCalledOnce();
  expect(send).not.toHaveBeenCalled();
  expect(api.isUnsure).toBe(false);
});
