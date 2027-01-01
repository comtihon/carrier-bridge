import { CarrierChat } from "./carrier-chat";

if (!customElements.get("carrier-chat")) customElements.define("carrier-chat", CarrierChat);

export { CarrierChat };
