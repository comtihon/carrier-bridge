import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Capabilities, Draft, GetToken, SessionView } from "../client";
import { Chat } from "../ui";
import styles from "../ui/styles.css?inline";

/** The properties with a setter. */
const PROPERTIES = ["getToken", "fetch", "capabilities"] as const;

/**
 * `<carrier-chat base-url session-id theme locale run-url>` with the property
 * `getToken`, and for shared chats `capabilities` (the answer to
 * `/capabilities`). Events: `open-link` (`{ href }`; `preventDefault()` when the
 * host opens it itself), `session-changed` and `needs-you` (the session),
 * `draft`, and `lost` when the user cannot see the session any more.
 */
export class CarrierChat extends HTMLElement {
  static readonly observedAttributes = ["base-url", "session-id", "theme", "locale", "run-url"];

  private root: Root | null = null;
  private token: GetToken = () => null;
  private send: typeof fetch | null = null;
  private able: Capabilities | undefined;

  get getToken(): GetToken {
    return this.token;
  }
  set getToken(getToken: GetToken) {
    this.token = getToken;
    this.render();
  }

  /** Instead of the browser's, for the fake server. */
  set fetch(send: typeof fetch) {
    this.send = send;
    this.render();
  }

  set capabilities(capabilities: Capabilities | undefined) {
    this.able = capabilities;
    this.render();
  }

  connectedCallback(): void {
    this.takeOverProperties();
    const shadow = this.shadowRoot ?? this.attachShadow({ mode: "open" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`:host { display: block; } ${styles}`);
    shadow.adoptedStyleSheets = [sheet];
    this.root = createRoot(shadow);
    this.render();
  }

  disconnectedCallback(): void {
    this.root?.unmount();
    this.root = null;
  }

  attributeChangedCallback(): void {
    this.render();
  }

  /**
   * A host may set a property before this class is defined, as while the script
   * is still loading. It is then one of the element itself and hides the setter.
   */
  private takeOverProperties(): void {
    for (const name of PROPERTIES) {
      const own = Object.getOwnPropertyDescriptor(this, name);
      if (!own) continue;
      Reflect.deleteProperty(this, name);
      Object.assign(this, { [name]: own.value as unknown });
    }
  }

  private render(): void {
    const baseUrl = this.getAttribute("base-url");
    const sessionId = this.getAttribute("session-id");
    const locale = this.getAttribute("locale");
    const runUrl = this.getAttribute("run-url");
    if (baseUrl === null || sessionId === null) {
      this.root?.render(null);
      return;
    }
    this.root?.render(
      createElement(Chat, {
        baseUrl,
        sessionId,
        getToken: this.token,
        capabilities: this.able,
        theme: this.getAttribute("theme") === "dark" ? "dark" : "light",
        ...(locale !== null && { locale }),
        ...(runUrl !== null && { runUrl }),
        ...(this.send && { fetch: this.send }),
        onOpenLink: (href) => !this.emit("open-link", { href }),
        onSessionChanged: (session: SessionView) => this.emit("session-changed", session),
        onLost: () => this.emit("lost", null),
        onNeedsYou: (session: SessionView) => this.emit("needs-you", session),
        onDraft: (draft: Draft) => this.emit("draft", draft),
      }),
    );
  }

  /** `false` when a listener called `preventDefault`. */
  private emit(name: string, detail: unknown): boolean {
    return this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, cancelable: true }));
  }
}
