import { CarrierChat } from "../element";
import { assistantSession, demoSession, FakeServer, longSession, workSession } from ".";

// `/` plays the demo, `/?assistant` a chat with the assistant, `/?work` one with several works, `/?entries=10000` opens a long session, `&theme=dark`.
const query = new URLSearchParams(location.search);
const length = Number(query.get("entries") ?? 0);
const short = query.has("work") ? workSession : query.has("assistant") ? assistantSession : demoSession;
const recording = length > 0 ? longSession(length) : short();
const server = new FakeServer(recording);

server.onMessage = (text) => {
  server.setState("working");
  const { id } = server.add({ kind: "agent", text: "", is_open: true });
  const words = `You said: ${text}`.split(/(?<= )/);
  const steps = words.map((word) => () => {
    server.append(id, word);
  });
  steps.push(() => {
    server.change(id, (entry) => (entry.kind === "agent" ? { ...entry, is_open: false } : entry));
    server.setState("idle");
  });
  steps.forEach((step, n) => setTimeout(step, 80 * (n + 1)));
};

const chat = new CarrierChat();
chat.setAttribute("base-url", "http://fake/api/v1/chat2");
chat.setAttribute("session-id", server.session.id);
chat.setAttribute("run-url", "https://bridge.example/#run=");
chat.setAttribute("theme", query.get("theme") ?? "light");
chat.fetch = server.fetch;
document.body.append(chat);
Object.assign(window, { server });
void server.play(recording.steps);
