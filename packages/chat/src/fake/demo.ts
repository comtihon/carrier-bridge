import { CarrierChat } from "../element";
import { assistantSession, demoSession, FakeChats, longSession, PEOPLE, sharedSession, workSession, type FakeServer } from ".";

// `/` plays the demo, `/?assistant` a chat with the assistant, `/?work` one with several works, `/?entries=10000` opens a long session, `&theme=dark`.
// `/?shared` shows one chat as two people see it, `&as=noor` as this one does.
const query = new URLSearchParams(location.search);
const length = Number(query.get("entries") ?? 0);
const short = query.has("work") ? workSession : query.has("assistant") ? assistantSession : demoSession;
const isSharedDemo = query.has("shared");
const recording = isSharedDemo ? sharedSession() : length > 0 ? longSession(length) : short();
const chats = new FakeChats();
if (isSharedDemo) chats.people = PEOPLE;
const server = chats.add("demo", recording);

server.onMessage = (text) => {
  reply(server, `You said: ${text}`);
};

function reply(to: FakeServer, text: string): void {
  to.setState("working");
  const { id } = to.add({ kind: "agent", text: "", is_open: true });
  const steps = text.split(/(?<= )/).map((word) => () => {
    to.append(id, word);
  });
  steps.push(() => {
    to.change(id, (entry) => (entry.kind === "agent" ? { ...entry, is_open: false } : entry));
    to.setState("idle");
  });
  steps.forEach((step, n) => setTimeout(step, 80 * (n + 1)));
}

async function show(person: string | null): Promise<void> {
  const chat = new CarrierChat();
  chat.setAttribute("base-url", "http://fake/api/v1/chat2");
  chat.setAttribute("session-id", server.session.id);
  chat.setAttribute("run-url", "https://bridge.example/#run=");
  chat.setAttribute("theme", query.get("theme") ?? "light");
  chat.getToken = () => person;
  chat.fetch = chats.fetch;
  document.body.append(chat);
  const headers = { Authorization: `Bearer ${person}` };
  const answer = await chats.fetch("http://fake/chat2/capabilities", { headers });
  chat.capabilities = (await answer.json()) as typeof chats.capabilities;
}

for (const person of isSharedDemo ? (query.get("as") ?? "mira,jonas").split(",") : [null]) void show(person);
Object.assign(window, { server });
void server.play(recording.steps);
