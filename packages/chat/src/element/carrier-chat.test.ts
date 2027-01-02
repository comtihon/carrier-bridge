import { waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { CarrierChat } from ".";
import { FakeServer, longSession } from "../fake";
import { fakeLayout } from "../ui/fake-layout";

beforeEach(fakeLayout);

test("shows the session in a shadow root and tells the host about it", async () => {
  const server = new FakeServer(longSession(5));
  expect(customElements.get("carrier-chat")).toBe(CarrierChat);
  const chat = new CarrierChat();
  const changed = vi.fn();
  chat.addEventListener("session-changed", changed);
  const getToken = vi.fn(() => "token");
  chat.getToken = getToken;
  chat.fetch = server.fetch;
  chat.setAttribute("base-url", "http://fake");
  chat.setAttribute("session-id", "demo");
  document.body.append(chat);
  await waitFor(() => {
    expect(chat.shadowRoot?.querySelector("h2")).toHaveTextContent("Demo");
  });
  expect(document.querySelector("h2")).toBeNull();
  expect(changed).toHaveBeenCalledOnce();
  expect(getToken).toHaveBeenCalled();
  chat.remove();
  expect(chat.shadowRoot?.querySelector("h2")).toBeNull();
});

test("takes over what the host set before the element was defined", async () => {
  const server = new FakeServer(longSession(5));
  const getToken = vi.fn(() => "token");
  const chat = document.createElement("late-chat");
  Object.assign(chat, { getToken, fetch: server.fetch });
  chat.setAttribute("base-url", "http://fake");
  chat.setAttribute("session-id", "demo");
  document.body.append(chat);
  customElements.define("late-chat", class extends CarrierChat {});
  await waitFor(() => {
    expect(chat.shadowRoot?.querySelector("h2")).toHaveTextContent("Demo");
  });
  expect(getToken).toHaveBeenCalled();
  chat.remove();
});
